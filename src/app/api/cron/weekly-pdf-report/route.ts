import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { generateWeeklyReportPdf } from '@/lib/reports/weekly-pdf';
import { assertCronAuth } from '@/lib/cron-auth';
import { readPaperTrades, RECORDED_CACHE } from '@/lib/trading/recorded-performance';

export const maxDuration = 120;
interface ProfileRow { id: string; email: string; full_name: string | null; plan: string | null; }
const htmlText = (text: string) => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));

export async function GET(request: NextRequest) {
  const unauthorized = assertCronAuth(request);
  if (unauthorized) return unauthorized;
  try {
    const resendKey = process.env.RESEND_API_KEY?.trim();
    if (!resendKey) return NextResponse.json({ ok: false, code: 'DELIVERY_UNAVAILABLE' }, { status: 503, headers: RECORDED_CACHE });
    const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { db: { schema: 'public' } });
    // This endpoint is explicitly bounded; never claim a truncated recipient list is complete.
    const profiles: ProfileRow[] = [], seen = new Set<string>();
    let expected: number | null = null;
    const deadline = AbortSignal.timeout(20000);
    do {
      const { data, error, count } = await supabase.from('profiles').select('id, email, full_name, plan', { count: 'exact' })
        .in('plan', ['ultra', 'enterprise', 'super_admin']).order('id', { ascending: true })
        .range(profiles.length, profiles.length + 99).abortSignal(deadline);
      if (error || !Array.isArray(data) || count === null || !Number.isSafeInteger(count) || count < 0 || count > 1000 ||
          (expected !== null && expected !== count) || (!data.length && profiles.length < count)) throw new Error('recipient_list_incomplete');
      expected = count;
      for (const profile of data as ProfileRow[]) {
        if (!profile.id || seen.has(profile.id) || !profile.email || !['ultra', 'enterprise', 'super_admin'].includes(profile.plan ?? '')) throw new Error('recipient_invalid');
        seen.add(profile.id); profiles.push(profile);
      }
      if (profiles.length > count) throw new Error('recipient_list_incomplete');
    } while (profiles.length < expected);
    const asOf = Date.now(), periodEnd = new Date(asOf).toISOString(), periodStart = new Date(asOf - 7 * 86400000).toISOString();
    const resend = new Resend(resendKey);
    let sent = 0, failed = 0;
    const started = Date.now();
    for (let index = 0; index < profiles.length; index++) {
      // Leave time to return a truthful partial-delivery response before platform termination.
      if (Date.now() - started > 60000) { failed += profiles.length - index; break; }
      const profile = profiles[index];
      try {
        const trades = await readPaperTrades(supabase, profile.id, asOf);
        const name = profile.full_name ?? profile.email.split('@')[0];
        const pdfBytes = await generateWeeklyReportPdf({ user_name: name, user_email: profile.email, period_start: periodStart, period_end: periodEnd, asOf, trades });
        const delivery = await resend.emails.send({ from: 'MIDAS <noreply@purama.dev>', to: [profile.email],
          subject: `MIDAS - Rapport paper (${periodStart.slice(0, 10)} au ${periodEnd.slice(0, 10)})`,
          html: `<h2>MIDAS - Rapport paper</h2><p>Bonjour ${htmlText(name)},</p><p>Rapport des positions paper clôturées, en USDT, en pièce jointe. Période UTC : [${periodStart}, ${periodEnd}). Aucun rendement futur garanti.</p>`,
          attachments: [{ filename: `midas-weekly-${periodEnd.slice(0, 10)}.pdf`, content: Buffer.from(pdfBytes).toString('base64') }] });
        if (delivery.error || !delivery.data?.id) throw new Error('delivery_failed');
        sent++;
      } catch { failed++; }
    }
    return NextResponse.json({ ok: failed === 0, status: failed ? 'partial_failure' : 'sent', recipients: profiles.length, sent, failed,
      period_start: periodStart, period_end: periodEnd, currency: 'USDT', retrySafe: false }, { status: failed ? 503 : 200, headers: RECORDED_CACHE });
  } catch { return NextResponse.json({ ok: false, code: 'REPORT_UNAVAILABLE' }, { status: 503, headers: RECORDED_CACHE }); }
}

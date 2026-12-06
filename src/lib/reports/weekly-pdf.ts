import { PDFDocument, StandardFonts, rgb, type PDFFont } from 'pdf-lib';
import { buildRecordedReport, recordedPeriod, selectRecordedPeriod } from '../trading/recorded-report.ts';
import type { RecordedTrade } from '../trading/recorded-performance.ts';

export interface WeeklyReportData {
  user_email: string;
  user_name: string;
  period_start: string;
  period_end: string;
  asOf: number;
  trades: RecordedTrade[];
}

/** Helvetica has finite character coverage. Unsupported codepoints are preserved
 * as readable Unicode escapes instead of dropping or replacing user text. */
function printable(text: string, font: PDFFont) {
  return Array.from(text).map(char => {
    if (char === '\n') return char;
    if (/[\u0000-\u001f\u007f]/.test(char)) return `\\u{${char.codePointAt(0)!.toString(16)}}`;
    try { font.encodeText(char); return char; }
    catch { return `\\u{${char.codePointAt(0)!.toString(16)}}`; }
  }).join('');
}
function wrapText(text: string, font: PDFFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of printable(text, font).split('\n')) {
    let line = '';
    for (const token of paragraph.match(/\S+\s*/g) ?? []) {
      if (line && font.widthOfTextAtSize(line + token.trimEnd(), size) > width) {
        lines.push(line.trimEnd()); line = '';
      }
      // Split only a token which cannot fit on a whole line (long names/URLs).
      for (const char of token) {
        if (line && font.widthOfTextAtSize(line + char, size) > width) {
          lines.push(line.trimEnd()); line = '';
        }
        if (line || char.trim()) line += char;
      }
    }
    lines.push(line.trimEnd());
  }
  return lines;
}
export async function generateWeeklyReportPdf(data: WeeklyReportData): Promise<Uint8Array> {
  const period = recordedPeriod(new URLSearchParams({ from: data.period_start, to: data.period_end }), data.asOf);
  const report = buildRecordedReport(selectRecordedPeriod(data.trades, period), data.asOf);
  const pdf = await PDFDocument.create();
  pdf.setTitle('MIDAS - Rapport paper réalisé');
  const font = await pdf.embedFont(StandardFonts.Helvetica), bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const width = 595.28, height = 841.89, margin = 48;
  let page = pdf.addPage([width, height]), y = height - margin;
  const line = (text: string, size = 11, strong = false) => {
    const face = strong ? bold : font;
    // A heading must keep at least two body lines with it.
    if (strong && size === 15 && y < 64 + size + 6 + 2 * 17) {
      page = pdf.addPage([width, height]); y = height - margin;
    }
    for (const part of wrapText(text, face, size, width - 2 * margin)) {
      if (y < 64) { page = pdf.addPage([width, height]); y = height - margin; }
      page.drawText(part, { x: margin, y, size, font: face, color: rgb(0.12, 0.15, 0.2) });
      y -= size + 6;
    }
  };
  const money = (value: number) => `${value.toFixed(2)} USDT`;
  const s = report.summary;
  line('MIDAS', 26, true);
  line('Rapport hebdomadaire - positions paper clôturées', 15, true);
  line(`Pour : ${data.user_name}`); line(data.user_email);
  line(`Début inclus : ${period.startInclusive}`);
  line(`Fin exclue : ${period.endExclusive}`);
  line(`Lecture : ${report.generatedAt} (UTC)`); line('');
  line('Performance réalisée', 15, true);
  line(`Positions clôturées : ${s.closedTrades}`);
  line(`Gagnantes : ${s.winningTrades} | Perdantes : ${s.losingTrades} | Équilibre : ${s.breakevenTrades}`);
  line(`Taux de réussite : ${s.winRate === null ? 'Indéfini (aucune clôture)' : s.winRate.toFixed(2) + ' %'}`);
  line(`P&L brut : ${money(s.grossPnl)}`);
  line(`Frais enregistrés : ${money(s.totalFees)}`);
  line(`P&L net : ${money(s.netPnl)}`, 13, true);
  line(`Drawdown réalisé en montant : ${money(s.maxDrawdown)}`);
  line(`Profit factor : ${s.profitFactor === null ? 'Indéfini (aucune perte)' : s.profitFactor.toFixed(4)}`);
  line(''); line('Toutes les paires clôturées', 15, true);
  if (!report.pairBreakdown.length) line('Aucune position clôturée dans cette période.');
  for (const pair of report.pairBreakdown) line(`${pair.pair} | ${pair.trades} positions | Net : ${money(pair.pnl)}`);
  line(''); line('Périmètre et limites', 15, true);
  line('Devise : USDT, sans conversion EUR ou USD. P&L net réalisé après frais enregistrés. Les positions ouvertes et leur P&L latent sont exclus.');
  line('Lecture paginée contrôlée, au plus 10000 positions du compte ; absence de snapshot transactionnel atomique. Une mutation de même cardinalité antérieure à la borne peut ne pas être détectée.');
  line('Drawdown calculé sur les clôtures regroupées par instant, sans capital de référence ni valorisation des positions ouvertes. Aucun ratio annualisé dérivé de cet historique réalisé.');
  line('Les chiffres décrivent un historique paper. Ils ne garantissent aucun rendement futur et ne constituent pas une validation scientifique globale. Aucun diagnostic IA ou effet du SHIELD n’est déduit de ces chiffres.');
  line('Les caractères hors police sont conservés sous forme \\u{codepoint}. Les lignes longues sont repliées et toutes les pages sont conservées.');
  const pages = pdf.getPages();
  pages.forEach((p, i) => p.drawText(`MIDAS | USDT | ${i + 1}/${pages.length}`, { x: margin, y: 30, size: 8, font }));
  return pdf.save();
}

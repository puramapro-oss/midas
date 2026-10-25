/**
 * GET /api/legal/my-data — export complet des données personnelles au format JSON
 * (droit à la portabilité, art. 20 RGPD ; page « Ma mémoire »). Lit réellement les
 * tables MIDAS contenant des données personnelles, jamais un stub `{success:true}`.
 *
 * `exchange_connections` est exporté avec une liste de colonnes explicite (jamais
 * `select('*')`) pour ne jamais inclure `api_key_encrypted`/`api_secret_encrypted`/
 * `encryption_iv` dans un fichier JSON téléchargeable, même chiffrées.
 *
 * Complétude (2026-09-26, audit gap RGPD) : `identity_fingerprints`,
 * `connect_accounts`, `connect_withdrawals`, `trading_settings`,
 * `trade_audit_logs`, `daily_performance`, `prime_tranches` (+ `subscriptions`/
 * `retractions`, trouvées dans le même grep exhaustif) sont aussi exportées.
 * `connect_accounts`/`connect_withdrawals` n'ont AUCUNE colonne secrète en base
 * (vérifié : ni clé API Stripe ni token OAuth — seulement `stripe_account_id`/
 * `stripe_transfer_id`, des identifiants de référence, jamais des secrets) donc
 * exportées avec la totalité de leurs colonnes utilisateur.
 */
import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { getLegalServiceClient } from '@/lib/legal/db';

const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store, max-age=0' };

export async function GET(_req: NextRequest) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();
    if (error || !user) return NextResponse.json({ error: 'Connexion requise.' }, { status: 401, headers: PRIVATE_HEADERS });

    const legalDb = getLegalServiceClient();

    const results = await Promise.all([
      supabase.from('profiles').select('*').eq('id', user.id).maybeSingle(),
      supabase.from('trades').select('*').eq('user_id', user.id),
      supabase.from('chat_messages').select('*').eq('user_id', user.id),
      supabase
        .from('exchange_connections')
        .select('id, exchange, is_active, is_testnet, status, last_connected_at, created_at, updated_at')
        .eq('user_id', user.id),
      legalDb.from('legal_acceptances').select('doc_type, version, accepted_at').eq('user_id', user.id),
      legalDb.from('cookie_consents').select('*').eq('user_id', user.id).maybeSingle(),
      // Empreinte anti-fraude : hash irréversible (jamais l'IBAN/téléphone/document en clair).
      supabase.from('identity_fingerprints').select('*').eq('account_id', user.id),
      // Stripe Connect : aucune clé API/secret en base sur cette table, seulement le statut KYC/onboarding.
      supabase
        .from('connect_accounts')
        .select(
          'stripe_account_id, country, default_currency, onboarding_completed, details_submitted, charges_enabled, payouts_enabled, kyc_verified_at, disabled_reason, capabilities, requirements, last_synced_at, created_at, updated_at'
        )
        .eq('user_id', user.id)
        .maybeSingle(),
      supabase
        .from('connect_withdrawals')
        .select('id, stripe_account_id, stripe_transfer_id, amount_eur, currency, status, error, created_at, completed_at')
        .eq('user_id', user.id),
      supabase.from('trading_settings').select('*').eq('user_id', user.id).maybeSingle(),
      supabase.from('trade_audit_logs').select('*').eq('user_id', user.id),
      supabase.from('daily_performance').select('*').eq('user_id', user.id),
      supabase
        .from('karma_split_log')
        .select(
          'id, stripe_invoice_id, amount_eur_gross, split_reward_eur, split_adya_eur, split_asso_eur, split_sasu_eur, status, skip_reason, created_at'
        )
        .eq('user_id', user.id),
      legalDb
        .from('prime_tranches')
        .select('id, app_id, palier, amount, scheduled_for, credited_at, cancelled_at, status, created_at')
        .eq('user_id', user.id),
      legalDb
        .from('subscriptions')
        .select(
          'id, app_id, stripe_subscription_id, stripe_customer_id, status, plan, started_at, ends_at, cancelled_at, cancel_reason, created_at, updated_at'
        )
        .eq('user_id', user.id),
      legalDb
        .from('retractions')
        .select('id, app_id, requested_at, amount_refunded, prime_deducted, processed, processed_at, notes')
        .eq('user_id', user.id),
      // Current broker storage is separate from the legacy exchange table.
      // Export the same metadata exposed by the account APIs, never ciphertext.
      legalDb.from('broker_connections')
        .select('id,provider,environment,platform,label,validation_state,permissions,last_validated_at,created_at')
        .eq('user_id', user.id),
      legalDb.from('live_trading_authorizations')
        .select('id,provider,broker_connection_id,credential_source,status,consent_version,consented_at,approved_at,revoked_at,updated_at')
        .eq('user_id', user.id),
    ]);

    if (results.some(({ error }) => error)) {
      return NextResponse.json({ error: 'Export indisponible. Réessaie plus tard.' }, { status: 503, headers: PRIVATE_HEADERS });
    }

    const [
      { data: profile },
      { data: trades },
      { data: chatMessages },
      { data: exchangeConnections },
      { data: acceptances },
      { data: cookieConsent },
      { data: identityFingerprints },
      { data: connectAccount },
      { data: connectWithdrawals },
      { data: tradingSettings },
      { data: tradeAuditLogs },
      { data: dailyPerformance },
      { data: karmaSplitLog },
      { data: primeTranches },
      { data: subscriptions },
      { data: retractions },
      { data: brokerConnections },
      { data: liveAuthorizations },
    ] = results;

    const exportPayload = {
      exportedAt: new Date().toISOString(),
      compte: { id: user.id, email: user.email, createdAt: user.created_at },
      profile: profile ?? null,
      trades: trades ?? [],
      conversationsIA: chatMessages ?? [],
      connexionsExchange: exchangeConnections ?? [],
      acceptationsLegales: acceptances ?? [],
      consentementCookies: cookieConsent ?? null,
      empreintesAntiFraude: identityFingerprints ?? [],
      compteStripeConnect: connectAccount ?? null,
      retraitsStripeConnect: connectWithdrawals ?? [],
      parametresTrading: tradingSettings ?? null,
      journalDecisionsTrading: tradeAuditLogs ?? [],
      performanceQuotidienne: dailyPerformance ?? [],
      repartitionKarma: karmaSplitLog ?? [],
      primesPaliers: primeTranches ?? [],
      abonnements: subscriptions ?? [],
      retractations: retractions ?? [],
      connexionsCourtiers: brokerConnections ?? [],
      autorisationsTrading: liveAuthorizations ?? [],
    };

    return new NextResponse(JSON.stringify(exportPayload, null, 2), {
      headers: {
        ...PRIVATE_HEADERS,
        'Content-Type': 'application/json',
        'Content-Disposition': 'attachment; filename="mes-donnees-midas.json"',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Export indisponible. Réessaie plus tard.' }, { status: 503, headers: PRIVATE_HEADERS });
  }
}

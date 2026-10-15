export type IntegrationKind = 'core' | 'ai' | 'payment' | 'market-data' | 'optional-feature';

export interface IntegrationDefinition {
  id: string;
  label: string;
  kind: IntegrationKind;
  required: boolean;
  env: string[];
  freeFallback?: string;
  note?: string;
}

export const INTEGRATIONS: readonly IntegrationDefinition[] = [
  { id: 'supabase', label: 'Supabase', kind: 'core', required: true, env: ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'] },
  { id: 'redis', label: 'Redis / Valkey', kind: 'core', required: true, env: ['REDIS_URL', 'REDIS_PASSWORD_FILE'], note: 'Instance staging privée ; aucun repli si le verrou est indisponible.' },
  { id: 'security', label: 'Secrets internes', kind: 'core', required: true, env: ['CRON_SECRET', 'ENCRYPTION_KEY'] },
  { id: 'anthropic', label: 'Anthropic / SMARANA', kind: 'ai', required: true, env: ['ANTHROPIC_API_KEY'], note: 'Analyse MIDAS et streaming Claude.' },
  { id: 'openai', label: 'OpenAI Whisper', kind: 'optional-feature', required: false, env: ['OPENAI_API_KEY'], note: 'Transcription vocale uniquement.' },
  { id: 'elevenlabs', label: 'ElevenLabs', kind: 'optional-feature', required: false, env: ['ELEVENLABS_API_KEY'], note: 'Synthese vocale uniquement.' },
  { id: 'stripe', label: 'Stripe', kind: 'payment', required: true, env: ['NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'INTERNAL_WEBHOOK_SECRET'] },
  { id: 'resend', label: 'Resend', kind: 'optional-feature', required: false, env: ['RESEND_API_KEY'], note: 'Emails, rapports et alertes de quota.' },
  { id: 'coinmarketcap', label: 'CoinMarketCap', kind: 'market-data', required: false, env: ['COINMARKETCAP_API_KEY'], freeFallback: 'CoinPaprika, Kraken, CoinGecko' },
  { id: 'coinmarketcal', label: 'CoinMarketCal', kind: 'market-data', required: false, env: ['COINMARKETCAL_API_KEY'], freeFallback: 'CoinPaprika' },
  { id: 'newsapi', label: 'NewsAPI', kind: 'market-data', required: false, env: ['NEWSAPI_API_KEY'], freeFallback: 'Free Crypto News, Reddit' },
  { id: 'etherscan', label: 'Etherscan', kind: 'market-data', required: false, env: ['ETHERSCAN_API_KEY'], freeFallback: 'Dune' },
  { id: 'dune', label: 'Dune', kind: 'market-data', required: false, env: ['DUNE_API_KEY'], freeFallback: 'Etherscan' },
  { id: 'whale-alert', label: 'Whale Alert', kind: 'market-data', required: false, env: ['WHALE_ALERT_API_KEY'], freeFallback: 'Kraken public trades' },
  { id: 'youtube', label: 'YouTube Data', kind: 'market-data', required: false, env: ['YOUTUBE_API_KEY'], freeFallback: 'Reddit, Google Trends' },
] as const;

function hasValue(name: string, environment: Record<string, string | undefined>): boolean {
  return Boolean(environment[name]?.trim());
}

export function getIntegrationConfiguration(environment: Record<string, string | undefined> = process.env) {
  return INTEGRATIONS.map((integration) => {
    const missing = integration.env.filter((name) => !hasValue(name, environment));
    return {
      ...integration, configured: missing.length === 0, missing,
      availability: missing.length === 0 ? 'not_probed' as const : 'not_configured' as const,
      evidence: 'configuration_only' as const,
    };
  });
}

// Core remains required for each capability; no default relaxation for existing callers.
export function getRequiredEnvironmentErrors(
  scope: IntegrationKind | 'all' = 'all',
  environment: Record<string, string | undefined> = process.env,
): string[] {
  return getIntegrationConfiguration(environment)
    .filter((integration) => integration.required && !integration.configured
      && (scope === 'all' || integration.kind === 'core' || integration.kind === scope))
    .flatMap((integration) => integration.missing.map((name) => `${integration.label}: ${name}`));
}

export const KEYLESS_DATA_SOURCES = [
  'Kraken public market data',
  'CoinGecko',
  'CoinPaprika',
  'DefiLlama',
  'Alternative.me Fear & Greed',
  'Reddit public feeds',
  'Google Trends public endpoint',
  'Free Crypto News',
] as const;

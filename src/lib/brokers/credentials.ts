// =============================================================================
// MIDAS — Broker connectors: credentials validation
// No credential is ever stored, logged, or hardcoded in this module. Every
// call receives credentials as a parameter — no module-level singleton.
// Final integration phase passes real per-user credentials through these
// same schemas; nothing here changes when that phase arrives.
// =============================================================================

import { z } from 'zod';
import { BrokerValidationError } from './errors.ts';
import type { BrokerKind } from './types.ts';

export const binanceCredentialsSchema = z.object({
  apiKey: z.string().min(10, 'Clé API Binance trop courte').max(256).trim(),
  secret: z.string().min(10, 'Secret API Binance trop court').max(256).trim(),
  testnet: z.boolean().default(true),
});
export type BinanceCredentials = z.infer<typeof binanceCredentialsSchema>;

export const metaApiCredentialsSchema = z.object({
  // MetaApi access tokens are JWTs and can legitimately exceed 2 KiB. Keep a
  // finite upper bound for input hardening without rejecting provider tokens.
  token: z.string().min(10, 'Token MetaApi trop court').max(4096).trim(),
  accountId: z.string().min(1, 'accountId MetaApi requis').trim(),
  region: z.string().min(1).max(32).default('sandbox'),
});
export type MetaApiCredentials = z.infer<typeof metaApiCredentialsSchema>;

export const fundedNextProgramPhaseSchema = z.enum(['evaluation', 'verification', 'funded']);
export type FundedNextProgramPhase = z.infer<typeof fundedNextProgramPhaseSchema>;

export const fundedNextCredentialsSchema = z.object({
  login: z.string().min(1, 'Login FundedNext requis').trim(),
  password: z.string().min(1, 'Mot de passe FundedNext requis'),
  server: z.string().min(1, 'Serveur MT FundedNext requis').trim(),
  programPhase: fundedNextProgramPhaseSchema,
});
export type FundedNextCredentials = z.infer<typeof fundedNextCredentialsSchema>;

export type BrokerCredentials<K extends BrokerKind> = K extends 'binance'
  ? BinanceCredentials
  : K extends 'metaapi'
    ? MetaApiCredentials
    : FundedNextCredentials;

const SCHEMAS = {
  binance: binanceCredentialsSchema,
  metaapi: metaApiCredentialsSchema,
  fundednext: fundedNextCredentialsSchema,
} as const;

/** Redacts any string field so credential values never reach logs/audit sinks. */
export function redactCredentials(raw: Record<string, unknown>): Record<string, unknown> {
  const redacted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    redacted[key] = typeof value === 'string' ? '[redacted]' : value;
  }
  return redacted;
}

export function validateCredentials<K extends BrokerKind>(
  kind: K,
  raw: unknown,
): BrokerCredentials<K> {
  const schema = SCHEMAS[kind];
  const result = schema.safeParse(raw);
  if (!result.success) {
    const reasons = result.error.issues.map((issue) => issue.message).join('; ');
    throw new BrokerValidationError(`Identifiants ${kind} invalides: ${reasons}`);
  }
  return result.data as BrokerCredentials<K>;
}

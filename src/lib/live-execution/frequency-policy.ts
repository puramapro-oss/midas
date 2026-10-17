import { z } from 'zod';

const settingsSchema = z.object({ minSignalScore: z.number().finite().min(0.7).max(1),
  maxOpenPositions: z.number().int().min(1).max(50), analysisIntervalMs: z.number().int().min(900000).max(86400000),
  maxEntriesPerHour: z.number().int().min(1).max(4), entryCooldownMs: z.number().int().min(900000).max(86400000) }).strict();
export const frequencyRequestSchema = z.discriminatedUnion('mode', [
  z.object({ provider: z.enum(['kraken', 'metaapi']), mode: z.enum(['prudent', 'balanced', 'dynamic']) }).strict(),
  z.object({ provider: z.enum(['kraken', 'metaapi']), mode: z.literal('custom'), settings: settingsSchema }).strict(),
]);
export const FREQUENCY_PRESETS = Object.freeze({
  prudent: { minSignalScore: 0.85, maxOpenPositions: 1, analysisIntervalMs: 3600000, maxEntriesPerHour: 1, entryCooldownMs: 3600000 },
  balanced: { minSignalScore: 0.8, maxOpenPositions: 2, analysisIntervalMs: 1800000, maxEntriesPerHour: 2, entryCooldownMs: 1800000 },
  dynamic: { minSignalScore: 0.7, maxOpenPositions: 3, analysisIntervalMs: 900000, maxEntriesPerHour: 4, entryCooldownMs: 900000 },
});

/** Draft only: never writes a risk setting, activates a worker or grants authority. */
export function prepareFrequencyPolicy(input: unknown, approvedServerPositions: number, currentUserPositions: number) {
  const request = frequencyRequestSchema.parse(input);
  if (![approvedServerPositions, currentUserPositions].every(n => Number.isSafeInteger(n) && n > 0)) {
    throw new Error('POSITION_LIMITS_UNAVAILABLE');
  }
  const settings = request.mode === 'custom' ? request.settings : FREQUENCY_PRESETS[request.mode];
  return { provider: request.provider, mode: request.mode, status: 'draft' as const, activated: false as const,
    settings: { ...settings, maxOpenPositions: Math.min(settings.maxOpenPositions, approvedServerPositions, currentUserPositions) },
    financialLimitsChanged: false as const, requiresQualifiedSignal: true as const,
    requiresExecutionPolicyApproval: true as const };
}

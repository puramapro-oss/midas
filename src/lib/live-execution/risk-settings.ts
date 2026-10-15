import { z } from 'zod';
import { resolveProviderRiskLimits, type LiveRiskLimits } from './risk-config';
import type { LiveProvider } from './types';

export const riskProviderSchema = z.enum(['kraken', 'metaapi']);

export const editableRiskSettingsSchema = z.object({
  maxOrderNotional: z.number().finite().positive(),
  maxExposure: z.number().finite().positive(),
  maxDailyLoss: z.number().finite().positive(),
  maxOpenPositions: z.number().int().positive(),
  maxLeverage: z.number().finite().positive(),
  maxDataAgeMs: z.number().int().positive(),
  maxSpreadBps: z.number().finite().positive(),
  maxSlippageBps: z.number().finite().positive(),
  emergencyStop: z.boolean(),
}).strict().superRefine((value, context) => {
  if (value.maxOrderNotional > value.maxExposure) context.addIssue({ code: 'custom', path: ['maxOrderNotional'],
    message: "Le montant par trade ne peut pas dépasser l'exposition totale." });
});

export const riskSettingsPatchSchema = editableRiskSettingsSchema.extend({
  provider: riskProviderSchema,
  expectedVersion: z.number().int().nonnegative(),
}).strict();

export type EditableRiskSettings = z.infer<typeof editableRiskSettingsSchema>;

export function providerRiskCeilings(provider: LiveProvider,
  environment: Readonly<Record<string, string | undefined>> = process.env):
  { configured: true; ceilings: LiveRiskLimits } | { configured: false } {
  const resolution = resolveProviderRiskLimits(provider, environment);
  return resolution.configured ? { configured: true, ceilings: resolution.limits } : { configured: false };
}

export function validateAgainstCeilings(settings: EditableRiskSettings, ceilings: LiveRiskLimits): string[] {
  const failures: string[] = [];
  for (const field of ['maxOrderNotional', 'maxExposure', 'maxDailyLoss', 'maxOpenPositions', 'maxLeverage',
    'maxDataAgeMs', 'maxSpreadBps', 'maxSlippageBps'] as const) {
    if (settings[field] > ceilings[field]) failures.push(field);
  }
  return failures;
}

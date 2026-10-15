export type LiveAuthority = { allowed: true; approvalRef: string } | { allowed: false; reason: string };

export function resolveLiveExecutionAuthority(environment: Readonly<Record<string, string | undefined>>): LiveAuthority {
  if (environment.LIVE_TRADING_ENABLED?.trim().toLowerCase() !== 'true') return { allowed: false, reason: 'LIVE_TRADING_DISABLED' };
  if (environment.MIDAS_D2_DECISION !== 'LIVE_APPROVED') return { allowed: false, reason: 'D2_NOT_LIVE_APPROVED' };
  if (environment.NIYAMA_LIVE_EXECUTION !== 'APPROVED') return { allowed: false, reason: 'NIYAMA_NOT_APPROVED' };
  const approvalRef = environment.LIVE_TRADING_APPROVAL_REF?.trim();
  if (!approvalRef || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{7,127}$/.test(approvalRef)) {
    return { allowed: false, reason: 'FINAL_APPROVAL_MISSING' };
  }
  return { allowed: true, approvalRef };
}

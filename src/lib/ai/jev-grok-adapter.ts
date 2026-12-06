import { z } from 'zod';
import type { ModeContext, ModelObservation } from './midas-modes';
import { prepareMidasMode } from './midas-modes';

const identifier = z.string().regex(/^[A-Za-z0-9._:/-]{1,128}$/);
const manifestSchema = z.strictObject({
  version: z.literal('midas.jev-grok-adapter/1'),
  guideSha256: z.string().regex(/^[a-f0-9]{64}$/),
  guideVersion: identifier,
  // Role names and model IDs must come from the actual guide/operator contract;
  // the six existing local agents are never relabelled as six Grok bots.
  roles: z.array(z.strictObject({ role: identifier, provider: identifier, model: identifier })).length(6),
});

/** Pure server-side input adapter, without prompts, SDK, IO or execution. A
 * supplied manifest is evidence to review, not proof of licensing or method
 * qualification. It cannot enable the Jev mode in prepareMidasMode. */
export function prepareJevGrokEvidence(
  context: ModeContext,
  manifest: unknown,
  slots: readonly { role: string; observation: ModelObservation }[],
) {
  const unavailable = (reason: string) => ({ status: 'unavailable' as const,
    reason, orderAuthority: false as const, methodQualified: false as const,
    providerCallsVerified: false as const, rows: [] });
  // Bound arrays/identifiers before schema parsing (including invalid arrays).
  if (!manifest || typeof manifest !== 'object' || !('roles' in manifest) ||
      !Array.isArray(manifest.roles) || manifest.roles.length !== 6 ||
      !Array.isArray(slots) || slots.length !== 6) return unavailable('six_role_contract_required');
  const parsed = manifestSchema.safeParse(manifest);
  if (!parsed.success) return unavailable('invalid_jev_grok_manifest');
  const roles = new Set(parsed.data.roles.map(item => item.role));
  if (roles.size !== 6) return unavailable('duplicate_role');
  const seen = new Set<string>();
  const rows = [];
  for (const slot of slots) {
    const configured = slot && parsed.data.roles.find(item => item.role === slot.role);
    if (!configured || seen.has(slot.role)) return unavailable('missing_or_duplicate_role');
    seen.add(slot.role);
    if (slot.observation?.provider !== configured.provider || slot.observation?.model !== configured.model) {
      return unavailable('model_contract_mismatch');
    }
    const receipt = prepareMidasMode('autonomous', context, [slot.observation]);
    if (receipt.status !== 'analysis_only') return unavailable(receipt.reason ?? 'invalid_role_evidence');
    rows.push({ role: slot.role, ...receipt.rows[0] });
  }
  rows.sort((a, b) => a.role.localeCompare(b.role));
  return { status: 'evidence_only' as const, reason: 'guide_rights_and_method_qualification_required',
    orderAuthority: false as const, methodQualified: false as const,
    providerCallsVerified: false as const, rows,
    guideSha256: parsed.data.guideSha256, guideVersion: parsed.data.guideVersion };
}

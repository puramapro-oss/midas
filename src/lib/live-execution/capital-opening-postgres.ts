import type { Pool } from 'pg';
import { CapitalOpeningLedgerCandidate, type CapitalOpeningServerPort, type OpeningCommitBinding } from './capital-opening-ledger';

type CapitalDatabaseScope = Readonly<{ role: string; ownerId: string; accountId: string }>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ROLE = /^(?!pg_)[a-z_][a-z0-9_]{0,62}$/;
const sharedRoles = new Set(['postgres', 'service_role', 'anon', 'authenticated']);
const RPCS = {
  reserve_capital_opening: {
    expression: 'midas.reserve_capital_opening($1::uuid, $2::uuid, $3::jsonb, $4::text)',
    args: ['p_owner', 'p_account', 'p_request', 'p_fingerprint'],
  },
  consume_capital_opening: {
    expression: 'midas.consume_capital_opening($1::uuid, $2::uuid, $3::uuid, $4::text, $5::bigint, $6::uuid)',
    args: ['p_owner', 'p_account', 'p_reservation', 'p_fingerprint', 'p_expected_revision', 'p_account_fence'],
  },
  bind_capital_broker_reference: {
    expression: 'midas.bind_capital_broker_reference($1::uuid, $2::uuid, $3::uuid, $4::text, $5::uuid, $6::text)',
    args: ['p_owner', 'p_account', 'p_reservation', 'p_fingerprint', 'p_dispatch_fence', 'p_reference'],
  },
  read_capital_broker_reference: {
    expression: 'midas.read_capital_broker_reference($1::uuid, $2::uuid, $3::uuid, $4::text)',
    args: ['p_owner', 'p_account', 'p_reservation', 'p_fingerprint'],
  },
  reconcile_capital_opening: {
    expression: 'midas.reconcile_capital_opening($1::uuid, $2::uuid, $3::text)',
    args: ['p_owner', 'p_account', 'p_event_id'],
  },
} as const satisfies Record<OpeningCommitBinding['rpc'], { expression: string; args: readonly string[] }>;

const SESSION_CHECK = `SELECT
  session_user = current_user AND current_user = $1::name AND r.rolcanlogin
    AND NOT (r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR r.rolreplication)
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles other WHERE other.oid <> r.oid
        AND pg_catalog.pg_has_role(r.oid, other.oid, 'MEMBER')
    ) AS "limitedRole",
  pg_catalog.current_setting('fsync') = 'on'
    AND pg_catalog.current_setting('synchronous_commit') = 'on' AS "durableSettings"
  FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`;

type Proof = NonNullable<Awaited<ReturnType<CapitalOpeningServerPort['verifyCommittedResponse']>>>;
const MAX_PENDING = 32;

/** Execute the existing registry RPCs over a direct, dedicated PostgreSQL pool.
 * The caller must provision and authenticate that pool and its owner/account scope
 * on the server. A successful commit observation still confers no broker transport authority.
 */
export function createPostgresCapitalOpeningLedger(pool: Pick<Pool, 'connect'>, input: CapitalDatabaseScope) {
  const scope = Object.freeze({ ...input });
  if (!ROLE.test(scope.role) || sharedRoles.has(scope.role) || !UUID.test(scope.ownerId) || !UUID.test(scope.accountId)) {
    throw new Error('CAPITAL_DATABASE_SCOPE_INVALID');
  }
  const proofs = new Map<string, Proof>();
  let inFlight = 0;
  const port: CapitalOpeningServerPort = {
    async rpc(rpc, args) {
      if (!Object.hasOwn(RPCS, rpc) || args.p_owner !== scope.ownerId || args.p_account !== scope.accountId) {
        throw new Error('CAPITAL_DATABASE_SCOPE_MISMATCH');
      }
      const spec = RPCS[rpc];
      if (Object.keys(args).length !== spec.args.length || spec.args.some(key => !Object.hasOwn(args, key))) {
        throw new Error('CAPITAL_DATABASE_ARGUMENTS_INVALID');
      }
      if (inFlight + proofs.size >= MAX_PENDING) throw new Error('CAPITAL_DATABASE_CAPACITY');
      inFlight++;
      try {
        const client = await pool.connect();
        let reusable = false;
        try {
          await client.query('BEGIN');
          await client.query("SET LOCAL lock_timeout = '3s'");
          await client.query("SET LOCAL statement_timeout = '5s'");
          await client.query("SET LOCAL synchronous_commit = 'on'");
          const session = await client.query<{ limitedRole: boolean; durableSettings: boolean }>(SESSION_CHECK, [scope.role]);
          if (session.rows.length !== 1 || session.rows[0].limitedRole !== true || session.rows[0].durableSettings !== true) {
            throw new Error('CAPITAL_DATABASE_SESSION_UNPROVEN');
          }
          const call = await client.query<{ receipt: unknown; xid: string }>(
            `SELECT ${spec.expression} AS receipt, pg_catalog.txid_current()::text AS xid`,
            spec.args.map(key => args[key]),
          );
          const row = call.rows[0];
          const data = row?.receipt;
          if (call.rows.length !== 1 || !data || typeof data !== 'object' || Array.isArray(data) ||
              !/^[1-9][0-9]{0,24}$/.test(row.xid) || !('transactionId' in data) || data.transactionId !== row.xid) {
            throw new Error('CAPITAL_DATABASE_TRANSACTION_UNBOUND');
          }
          const commit = await client.query('COMMIT');
          if (commit.command !== 'COMMIT') throw new Error('CAPITAL_DATABASE_COMMIT_UNPROVEN');
          reusable = true;
          proofs.set(row.xid, { rpc, ownerId: scope.ownerId, accountId: scope.accountId,
            transactionId: row.xid, evidenceRef: `postgres-commit:${row.xid}` });
          return { data, error: null };
        } finally {
          // A lost COMMIT response may already be durable. Drop the connection,
          // return no proof and let the existing ledger hold UNKNOWN.
          client.release(!reusable);
        }
      } finally {
        inFlight--;
      }
    },
    async verifyCommittedResponse(binding) {
      const result = proofs.get(binding.transactionId);
      if (!result || result.rpc !== binding.rpc || result.ownerId !== binding.ownerId || result.accountId !== binding.accountId) return null;
      proofs.delete(binding.transactionId);
      return result;
    },
  };
  return new CapitalOpeningLedgerCandidate(port);
}

"""Generate local SQL: pg_temp fixtures, bounded transaction, unconditional rollback."""
import hashlib
from pathlib import Path
import re

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
old = (ROOT / "supabase/migrations/20261016020000_live_execution_foundation.sql").read_text()
match = re.search(r"CREATE OR REPLACE FUNCTION midas\.approve_live_trading_authorization\([\s\S]+?END \$\$;", old)
old_function = match.group(0)
body = old_function.split("AS $$", 1)[1].rsplit("$$;", 1)[0]
check = f"""SELECT json_build_object('deployed_rpc_matches_foundation',
 md5(prosrc)='{hashlib.md5(body.encode()).hexdigest()}')
 FROM pg_proc WHERE oid='midas.approve_live_trading_authorization(uuid,text,uuid,text,text,timestamptz,text)'::regprocedure;
"""
prefix = "BEGIN;\nSET LOCAL statement_timeout='20s';\nSET LOCAL lock_timeout='2s';\n" + check
fixtures = (HERE / "approval-fixtures.sql").read_text()
legacy_case = """
SELECT pg_temp.reset_fixture();
UPDATE pg_temp.live_trading_authorizations SET status='revoked',revoked_at=now();
SELECT pg_temp.approve_live_trading_authorization(
 '11111111-1111-4111-8111-111111111111','metaapi',NULL,'system','fixture-v1',
 now()-interval '1 hour','fixture-only:legacy');
SELECT json_build_object('legacy_revocation_erased',
 (SELECT status='approved' AND revoked_at IS NULL FROM pg_temp.live_trading_authorizations),
 'real_consent_writes',0);
"""
new_function = (ROOT / "supabase/migrations/20261020140000_live_approval_existing_consent.sql").read_text()
for name, function, cases in [
    ("approval-red.sql", old_function, legacy_case),
    ("approval-green.sql", new_function, (HERE / "approval-cases.sql").read_text()),
]:
    # Only fixture objects may be mutated. Schema qualification in function bodies
    # and ACL statements is rewritten to this connection's temporary namespace.
    isolated = function.replace("midas.", "pg_temp.").replace("search_path=pg_catalog,midas", "search_path=pg_catalog,pg_temp")
    assert not re.search(r"\b(?:UPDATE|INSERT INTO|DELETE FROM|CREATE OR REPLACE FUNCTION)\s+midas\.", isolated)
    (HERE / name).write_text(prefix + fixtures + isolated + "\n" + cases + "\nROLLBACK;\n")
print("ISOLATED_SQL_PREPARED_NO_EXECUTION")

"""Read fixed-field staging diagnostic only; never read a candidate token."""
import json
import os
from pathlib import Path
import stat

path = Path("/opt/purama/apps/midas/runtime/metaapi-token.validation.json")
if not path.exists():
    print(json.dumps({"status": "NOT_YET_SUBMITTED"}))
    raise SystemExit(0)
fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
try:
    info = os.fstat(fd)
    if not (stat.S_ISREG(info.st_mode) and info.st_uid == 0 and info.st_nlink == 1
            and stat.S_IMODE(info.st_mode) == 0o600 and info.st_size <= 16384):
        raise SystemExit("UNSAFE_DIAGNOSTIC_FILE")
    data = json.loads(os.read(fd, 16385))
finally:
    os.close(fd)

allowed_codes = {
    "TOKEN_FORMAT", "TOKEN_JSON_INVALID", "TOKEN_ALGORITHM", "TOKEN_TIME_INVALID",
    "ACCESS_RULES_MISSING_OR_INVALID", "ACCESS_RULE_SCHEMA_INVALID",
    "ACCOUNT_RESOURCES_MISSING_OR_INVALID", "ACCOUNT_RESOURCE_SCHEMA_INVALID",
    "ACCOUNT_ENTITY_NOT_EXCLUSIVE", "ACCOUNT_SCOPE_WILDCARD_FORBIDDEN", "ACCOUNT_SCOPE_MISMATCH",
    "REST_RULE_IDENTITY_CONFLICT", "REST_RULE_MISSING",
    "REST_ROLES_SCHEMA_INVALID", "REST_METHODS_SCHEMA_INVALID",
    "REST_READER_ROLE_MISSING", "REST_WRITER_ROLE_MISSING",
    "CALCULATE_MARGIN_WRITER_GRANT_MISSING", "TRADE_WRITER_GRANT_MISSING",
}
allowed_checks = {
    "jwt_format", "algorithm_rs512", "validity_window", "account_scope_exact",
    "rest_rule_found", "reader_role", "writer_role", "calculate_margin_method",
    "trade_method", "calculate_margin", "trade", "method_wildcard_used",
}
result = {
    "status": data.get("status") if data.get("status") in {"PASS_CLAIMS", "BLOCKED_CLAIMS"} else "UNKNOWN",
    "checks": {k: v for k, v in data.get("checks", {}).items() if k in allowed_checks and type(v) is bool},
    "blockers": [code for code in data.get("blockers", []) if code in allowed_codes],
    "candidate_written": data.get("candidate_written") is True,
    "active_vault_unchanged": data.get("active_vault_unchanged") is True,
    "provider_calls": 0 if data.get("provider_calls") == 0 else "UNKNOWN",
    "signature_verified_locally": False,
}
print(json.dumps(result))

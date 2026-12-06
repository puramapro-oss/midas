"""Independent read/margin probes with fixed-field progress; no order endpoint."""
import datetime as dt
import fcntl
import hmac
import json
import os
import re
import resource
import stat
import time

# The reviewed maintenance module is injected in memory by the SSH launcher.
resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
os.umask(0o077)
rotation.require(os.getuid() == 0, "ROOT_REQUIRED")
runtime = rotation.ROOT / "runtime"
rotation.require(not runtime.is_symlink() and runtime.stat().st_uid == 0
                 and runtime.stat().st_mode & 0o022 == 0, "RUNTIME_DIRECTORY")
fd = os.open(runtime / ".metaapi-rotation.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
info = os.fstat(fd)
rotation.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
                 and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
original = rotation.private_read(runtime / ".env")
env = rotation.parse_vault(original)
risk = rotation.protected_runtime(env)
candidate_raw = rotation.private_read(runtime / "metaapi-token.secret", 4096)
candidate = candidate_raw.decode()
staging = rotation.parse_vault(rotation.private_read(rotation.ROOT / "staging/runtime/.env"))
rotation.require(not hmac.compare_digest(candidate, staging["METAAPI_TOKEN"]), "STAGING_TOKEN_REUSE")
claims = rotation.token_claims(candidate, env["METAAPI_ACCOUNT_ID"], time.time())
checks = {}


def probe(label, token, path, body=None):
    started = time.monotonic()
    try:
        result = rotation.provider_call(env, token, path, body)
        checks[label] = {"status": "PASS", "http": 200}
    except Exception as error:
        code = str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z0-9_]+", str(error)) else type(error).__name__
        checks[label] = {"status": "BLOCKED", "reason": code}
        result = None
    checks[label]["latency_ms"] = round((time.monotonic() - started) * 1000)
    print(json.dumps({"probe": label, **checks[label]}), flush=True)
    return result


old_account = probe("previous_token_account", env["METAAPI_TOKEN"], "/account-information")
account = probe("candidate_account", candidate, "/account-information")
identity = isinstance(account, dict) and all(account.get(k) == expected for k, expected in {
    "platform": "mt4", "server": "VantageMarkets-Live 6", "type": "ACCOUNT_TRADE_MODE_REAL",
    "currency": "USD", "tradeAllowed": True, "investorMode": False,
}.items())
same_login = (identity and isinstance(old_account, dict) and account.get("login") is not None
              and account.get("login") == old_account.get("login"))
positions = probe("candidate_positions", candidate, "/positions")
orders = probe("candidate_orders", candidate, "/orders")
rows, inputs = [], []
for symbol in rotation.SYMBOLS:
    spec = probe(symbol + "_specification", candidate, f"/symbols/{symbol}/specification")
    quote = probe(symbol + "_price", candidate, f"/symbols/{symbol}/current-price")
    if not isinstance(spec, dict) or not isinstance(quote, dict):
        rows.append({"symbol": symbol, "status": "BLOCKED", "reason": "SPEC_OR_QUOTE_UNAVAILABLE"})
        continue
    try:
        row = rotation.quote_review(symbol, spec, quote, env, risk, dt.datetime.now(dt.timezone.utc))
        row["status"] = "PASS_READ"
        row["eligible_under_tested_limits"] = all(row[key] for key in (
            "fresh", "notional_within_limit", "spread_within_limit", "estimated_slippage_within_limit",
            "market_orders_declared_supported", "full_trading_mode_declared", "sl_tp_declared_supported",
        )) and row["minimum_stop_distance"] is not None
        rows.append(row)
        inputs.append((row["eligible_under_tested_limits"], row["fresh"],
                       {"symbol": symbol, "type": "ORDER_TYPE_BUY", "volume": spec["minVolume"], "openPrice": quote["ask"]}))
    except Exception as error:
        code = str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z0-9_]+", str(error)) else "QUOTE_REVIEW_FAILED"
        rows.append({"symbol": symbol, "status": "BLOCKED", "reason": code})

margin = None
diagnostic = None
if inputs and identity:
    diagnostic = sorted(inputs, key=lambda item: (item[0], item[1]), reverse=True)[0][2]
    margin = probe("candidate_calculate_margin", candidate, "/calculate-margin", diagnostic)
margin_ok = isinstance(margin, dict) and rotation.finite(margin.get("margin"), False)
unchanged = rotation.private_read(runtime / ".env") == original
candidate_unchanged = hmac.compare_digest(rotation.private_read(runtime / "metaapi-token.secret", 4096), candidate_raw)
rotation.protected_runtime(env)
print(json.dumps({
    "report": {
        "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "claims": claims, "candidate_matches_expected_account_identity": identity,
        "same_broker_login_as_previous_token": bool(same_login),
        "reads": {"positions": isinstance(positions, list), "orders": isinstance(orders, list)},
        "probes": checks, "symbols": rows,
        "calculate_margin": {
            "status": "PASS" if margin_ok else "BLOCKED", "diagnostic_only": True,
            "input": diagnostic,
            "free_margin_sufficient": bool(margin_ok and isinstance(account, dict)
                and rotation.finite(account.get("freeMargin"), False) and account["freeMargin"] > margin["margin"]),
        },
        "active_vault_unchanged": unchanged, "candidate_unchanged": candidate_unchanged,
        "services_recreated": 0, "trade_endpoint_calls": 0, "vault_install": "NOT_REQUESTED",
        "broker_execution_verified": False,
    }
}, allow_nan=False), flush=True)
os.close(fd)

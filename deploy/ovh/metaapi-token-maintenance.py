#!/usr/bin/env python3
"""Account-scoped MetaApi rotation. No trade endpoint; secrets never returned."""
import argparse
import base64
import datetime as dt
import fcntl
import hashlib
import hmac
import json
import math
import os
from pathlib import Path
import re
import resource
import stat
import subprocess
import tempfile
import time
import urllib.error
import urllib.request

ROOT = Path("/opt/purama/apps/midas")
OWNER = "930423a7-d4ae-4d24-a4c4-fa9edb0546b2"
GUARDS = {"LIVE_TRADING_ENABLED": "false", "MIDAS_D2_DECISION": "A", "NIYAMA_LIVE_EXECUTION": "DENIED"}
CONTAINERS = ("purama-midas", "purama-midas-watchdog", "purama-midas-live-worker", "purama-midas-analysis-worker")
SYMBOLS = ("EURUSD", "LTCUSD", "ADAUSD", "XLMUSD", "BCHUSD")
METHODS = {"metaapi-api:rest:public:trade:calculateMargin", "metaapi-api:rest:public:trade:trade"}


def require(condition, code):
    if not condition:
        raise ValueError(code)


def private_read(path, limit=65536):
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
    try:
        info = os.fstat(fd)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1, "UNSAFE_FILE")
        require(info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_PERMISSIONS")
        require(info.st_size <= limit, "FILE_TOO_LARGE")
        data = os.read(fd, limit + 1)
        require(len(data) <= limit, "FILE_TOO_LARGE")
        return data
    finally:
        os.close(fd)


def parse_vault(raw):
    result = {}
    for line in raw.decode().splitlines():
        if "=" in line and not line.startswith("#"):
            key, value = line.split("=", 1)
            require(key not in result, "DUPLICATE_ENV_KEY")
            result[key] = value
    require(result.get("LIVE_TRADING_ENABLED") == "false", "LIVE_BOUNDARY")
    require(bool(result.get("METAAPI_TOKEN")), "ACTIVE_TOKEN_MISSING")
    return result


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, "TOKEN_DUPLICATE_FIELD")
        result[key] = value
    return result


def method_covers(pattern, required):
    """Whole-segment wildcards only, confined to the MetaApi REST application."""
    parts = pattern.split(":")
    expected = required.split(":")
    return (len(parts) == 5 and parts[:2] == ["metaapi-api", "rest"]
            and all(part == wanted or part == "*" for part, wanted in zip(parts[2:], expected[2:])))


def candidate_diagnostic(token, account, now):
    # Only fixed names, booleans and fixed error codes may leave this function.
    checks = dict.fromkeys(("jwt_format", "algorithm_rs512", "validity_window", "account_scope_exact",
                           "rest_rule_found", "reader_role", "writer_role",
                           "calculate_margin_method", "trade_method",
                           "calculate_margin", "trade", "method_wildcard_used"), False)
    errors = []
    report = {"schema": "midas.metaapi-candidate-diagnostic.v1", "checks": checks,
              "blockers": errors, "signature_verified_locally": False,
              "provider_authentication": "NOT_TESTED", "trade_endpoint_calls": 0}
    try:
        require(isinstance(token, str) and 10 <= len(token) <= 4096
                and re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", token, re.ASCII), "TOKEN_FORMAT")
        checks["jwt_format"] = True
        parts = token.split(".")
        try:
            header, claims = [json.loads(base64.urlsafe_b64decode(part + "=" * (-len(part) % 4)),
                                        object_pairs_hook=unique_object) for part in parts[:2]]
        except (ValueError, UnicodeError):
            raise ValueError("TOKEN_JSON_INVALID") from None
        require(isinstance(header, dict) and isinstance(claims, dict), "TOKEN_JSON_INVALID")
        require(header.get("alg") == "RS512", "TOKEN_ALGORITHM")
        checks["algorithm_rs512"] = True
        require(all(type(claims[name]) in (int, float) and math.isfinite(claims[name])
                    for name in ("exp", "nbf") if name in claims), "TOKEN_TIME_INVALID")
        require(claims.get("exp", now + 1) > now and claims.get("nbf", now) <= now, "TOKEN_TIME_INVALID")
        checks["validity_window"] = True
        rules = claims.get("accessRules")
        require(isinstance(rules, list) and rules, "ACCESS_RULES_MISSING_OR_INVALID")
        scope_ok = True
        for rule in rules:
            require(isinstance(rule, dict), "ACCESS_RULE_SCHEMA_INVALID")
            resources = rule.get("resources")
            require(isinstance(resources, list) and resources, "ACCOUNT_RESOURCES_MISSING_OR_INVALID")
            for item in resources:
                fields = item.split(":") if isinstance(item, str) else []
                if len(fields) != 3 or not fields[1]:
                    errors.append("ACCOUNT_RESOURCE_SCHEMA_INVALID")
                    scope_ok = False
                elif fields[0] != "account":
                    errors.append("ACCOUNT_ENTITY_NOT_EXCLUSIVE")
                    scope_ok = False
                elif "*" in fields[2]:
                    errors.append("ACCOUNT_SCOPE_WILDCARD_FORBIDDEN")
                    scope_ok = False
                elif fields[2] != account:
                    errors.append("ACCOUNT_SCOPE_MISMATCH")
                    scope_ok = False
            identified = rule.get("id") == "metaapi-rest-api"
            named = rule.get("application") == "metaapi-api" and rule.get("service") == "rest"
            if not (identified or named):
                continue
            require(not identified or (rule.get("application", "metaapi-api") == "metaapi-api"
                    and rule.get("service", "rest") == "rest"), "REST_RULE_IDENTITY_CONFLICT")
            checks["rest_rule_found"] = True
            roles, methods = rule.get("roles", []), rule.get("methods", [])
            require(isinstance(roles, list) and all(isinstance(r, str) for r in roles), "REST_ROLES_SCHEMA_INVALID")
            require(isinstance(methods, list) and all(isinstance(m, str) for m in methods), "REST_METHODS_SCHEMA_INVALID")
            checks["reader_role"] |= "reader" in roles
            checks["writer_role"] |= "writer" in roles
            # A writer role from another rule must not promote a reader-only grant.
            for label, required in (("calculate_margin", "metaapi-api:rest:public:trade:calculateMargin"),
                                    ("trade", "metaapi-api:rest:public:trade:trade")):
                matches = [m for m in methods if method_covers(m, required)]
                checks[label + "_method"] |= bool(matches)
                if matches and "writer" in roles:
                    checks[label] = True
                    checks["method_wildcard_used"] |= any("*" in m for m in matches)
        checks["account_scope_exact"] = scope_ok
        for label, code in (("rest_rule_found", "REST_RULE_MISSING"),
                            ("reader_role", "REST_READER_ROLE_MISSING"),
                            ("writer_role", "REST_WRITER_ROLE_MISSING"),
                            ("calculate_margin", "CALCULATE_MARGIN_WRITER_GRANT_MISSING"),
                            ("trade", "TRADE_WRITER_GRANT_MISSING")):
            if not checks[label]:
                errors.append(code)
    except ValueError as error:
        # All errors raised above are constants, never arbitrary claim content.
        errors.append(str(error))
    report["blockers"] = list(dict.fromkeys(errors))
    report["status"] = "PASS_CLAIMS" if not errors else "BLOCKED_CLAIMS"
    return report


def token_claims(token, account, now):
    report = candidate_diagnostic(token, account, now)
    require(not report["blockers"], report["blockers"][0] if report["blockers"] else "TOKEN_CLAIMS")
    return {"account_scope_exact": True, "reader_writer_claims": True,
            "margin_trade_method_claims": True, "signature_verified_locally": False,
            "method_wildcard_used": report["checks"]["method_wildcard_used"]}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *_args, **_kwargs):
        return None


def provider_call(env, token, path, body=None):
    account, region = env["METAAPI_ACCOUNT_ID"], env["METAAPI_REGION"]
    require(re.fullmatch(r"[a-zA-Z0-9-]{3,128}", account) and re.fullmatch(r"[a-z0-9-]{2,32}", region), "ACCOUNT_CONFIGURATION")
    allowed = {"/account-information", "/positions", "/orders", "/calculate-margin"}
    allowed.update(f"/symbols/{symbol}/{suffix}" for symbol in SYMBOLS for suffix in ("specification", "current-price"))
    require(path in allowed and ((body is None and path != "/calculate-margin")
                                or (body is not None and path == "/calculate-margin")), "ENDPOINT_FORBIDDEN")
    url = f"https://mt-client-api-v1.{region}.agiliumtrade.ai/users/current/accounts/{account}{path}"
    request = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                     headers={"auth-token": token, "Accept": "application/json", "Content-Type": "application/json"})
    try:
        with urllib.request.build_opener(NoRedirect).open(request, timeout=15) as response:
            data = response.read(2_000_001)
            require(response.status == 200 and len(data) <= 2_000_000, "PROVIDER_RESPONSE")
            return json.loads(data)
    except urllib.error.HTTPError as error:
        # No response body, request header, account login or arbitrary provider text.
        raise ValueError(f"METAAPI_HTTP_{error.code}") from None


def protected_runtime(env, require_running=True):
    states = json.loads(subprocess.check_output(["docker", "inspect", *CONTAINERS], text=True))
    for item in states:
        values = dict(line.split("=", 1) for line in item["Config"]["Env"] if "=" in line)
        require(all(values.get(k) == v for k, v in GUARDS.items()), "RUNTIME_GUARD")
        require(not require_running or item["State"]["Status"] == "running", "RUNTIME_UNAVAILABLE")
    require(env.get("MIDAS_PERSONAL_OWNER_ID") == OWNER, "OWNER_MISMATCH")
    sql = f"""SELECT json_build_object(
      'halt',(SELECT trading_halted FROM public.system_settings WHERE id=1),
      'risk',(SELECT row_to_json(r) FROM (SELECT max_order_notional,max_data_age_ms,max_spread_bps,max_slippage_bps,emergency_stop
        FROM midas.user_risk_settings WHERE user_id='{OWNER}' AND provider='metaapi') r));"""
    data = json.loads(subprocess.check_output(["docker", "exec", "purama-midas-supabase-db-production",
        "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-c", sql], text=True))
    require(data["halt"] is True and isinstance(data["risk"], dict), "DATABASE_GUARD")
    return data["risk"]


def finite(value, positive=True):
    return type(value) in (int, float) and math.isfinite(value) and (value > 0 if positive else value >= 0)


def quote_review(symbol, spec, quote, env, risk, now):
    require(spec.get("symbol") == symbol and quote.get("symbol") == symbol, "SYMBOL_IDENTITY")
    require(all(finite(spec.get(k)) for k in ("contractSize", "minVolume", "maxVolume", "volumeStep")), "SYMBOL_SPECIFICATION")
    require(finite(quote.get("bid")) and finite(quote.get("ask")) and quote["ask"] >= quote["bid"], "QUOTE_INVALID")
    try:
        stamp = dt.datetime.fromisoformat(quote["time"].replace("Z", "+00:00"))
        require(stamp.tzinfo is not None, "QUOTE_TIME")
        age = (now - stamp).total_seconds() * 1000
    except (KeyError, TypeError, AttributeError, ValueError):
        age = None
    limits = {}
    for field, suffix in (("max_order_notional", "MAX_ORDER_NOTIONAL"), ("max_data_age_ms", "MAX_DATA_AGE_MS"),
                          ("max_spread_bps", "MAX_SPREAD_BPS"), ("max_slippage_bps", "MAX_SLIPPAGE_BPS")):
        server = float(env["MIDAS_VANTAGE_RISK_" + suffix])
        personal = float(risk[field])
        require(finite(server) and finite(personal), "RISK_LIMIT_INVALID")
        limits[field] = min(server, personal)
    notional = spec["minVolume"] * spec["contractSize"] * quote["ask"]
    spread = 10000 * (quote["ask"] - quote["bid"]) / ((quote["ask"] + quote["bid"]) / 2)
    require(finite(notional) and finite(spread, False), "QUOTE_ARITHMETIC")
    order_types = spec.get("allowedOrderTypes", [])
    stops = finite(spec.get("stopsLevel"), False) and finite(spec.get("point"))
    stop_distance = spec["stopsLevel"] * spec["point"] if stops else None
    require(stop_distance is None or finite(stop_distance, False), "QUOTE_ARITHMETIC")
    return {"symbol": symbol, "quote_age_ms": age, "min_volume": spec["minVolume"],
            "min_notional_usd": notional if spec.get("profitCurrency") == "USD" else None,
            "spread_bps": spread, "limits": limits,
            "fresh": age is not None and 0 <= age <= limits["max_data_age_ms"],
            "notional_within_limit": spec.get("profitCurrency") == "USD" and notional <= limits["max_order_notional"],
            "spread_within_limit": spread <= limits["max_spread_bps"],
            "estimated_slippage_within_limit": spread / 2 <= limits["max_slippage_bps"],
            "market_orders_declared_supported": isinstance(order_types, list) and "SYMBOL_ORDER_MARKET" in order_types,
            "full_trading_mode_declared": spec.get("tradeMode") == "SYMBOL_TRADE_MODE_FULL",
            "sl_tp_declared_supported": isinstance(order_types, list) and {"SYMBOL_ORDER_SL", "SYMBOL_ORDER_TP"} <= set(order_types),
            "minimum_stop_distance": stop_distance,
            "broker_execution_verified": False}


def qualify(env, token, risk, call=provider_call):
    claims = token_claims(token, env["METAAPI_ACCOUNT_ID"], time.time())
    previous = call(env, env["METAAPI_TOKEN"], "/account-information")
    current = call(env, token, "/account-information")
    require(all(current.get(k) == expected for k, expected in {
        "platform": "mt4", "server": "VantageMarkets-Live 6", "type": "ACCOUNT_TRADE_MODE_REAL",
        "currency": "USD", "tradeAllowed": True, "investorMode": False}.items()), "BROKER_ACCOUNT_IDENTITY_OR_PERMISSION")
    require(current.get("login") is not None and current.get("login") == previous.get("login"), "BROKER_LOGIN_MISMATCH")
    require(isinstance(call(env, token, "/positions"), list) and isinstance(call(env, token, "/orders"), list), "READ_CONTRACT")
    rows, diagnostic = [], None
    for symbol in SYMBOLS:
        try:
            spec = call(env, token, f"/symbols/{symbol}/specification")
            quote = call(env, token, f"/symbols/{symbol}/current-price")
            row = quote_review(symbol, spec, quote, env, risk, dt.datetime.now(dt.timezone.utc))
            rows.append(row)
            if diagnostic is None or row["fresh"]:
                diagnostic = {"symbol": symbol, "type": "ORDER_TYPE_BUY", "volume": spec["minVolume"], "openPrice": quote["ask"]}
        except ValueError as error:
            code = str(error) if re.fullmatch(r"[A-Z0-9_]+", str(error)) else "SYMBOL_CHECK_FAILED"
            rows.append({"symbol": symbol, "status": "BLOCKED", "reason": code})
    require(diagnostic is not None, "NO_MARGIN_DIAGNOSTIC_INPUT")
    margin = call(env, token, "/calculate-margin", diagnostic)
    require(isinstance(margin, dict) and finite(margin.get("margin"), False), "MARGIN_RESPONSE")
    return {"claims": claims, "authenticated_identity_matches_old_token": True, "reads": "PASS",
            "calculate_margin": {"status": "PASS", "http": 200, "input": diagnostic, "diagnostic_only": True,
                                 "free_margin_sufficient": finite(current.get("freeMargin"), False) and current["freeMargin"] > margin["margin"]},
            "symbols": rows, "trade_endpoint_calls": 0, "trading_permission_flag_changed": False}


def replace_token(original, token):
    env = parse_vault(original)
    require(re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", token, re.ASCII), "TOKEN_FORMAT")
    changed = b"".join(
        ("METAAPI_TOKEN=" + token + ("\r\n" if line.endswith(b"\r\n") else "\n" if line.endswith(b"\n") else "")).encode()
        if line.startswith(b"METAAPI_TOKEN=") else line for line in original.splitlines(keepends=True)
    )
    require({k: v for k, v in parse_vault(changed).items() if k != "METAAPI_TOKEN"} ==
            {k: v for k, v in env.items() if k != "METAAPI_TOKEN"}, "UNEXPECTED_CONFIG_CHANGE")
    return changed


def atomic_private(path, data):
    fd, temp = tempfile.mkstemp(prefix=".metaapi-atomic-", dir=path.parent)
    try:
        with os.fdopen(fd, "wb") as stream:
            stream.write(data)
            stream.flush()
            os.fsync(stream.fileno())
        os.replace(temp, path)
        parent = os.open(path.parent, os.O_RDONLY)
        try:
            os.fsync(parent)
        finally:
            os.close(parent)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)


def install_candidate(runtime, original, candidate):
    require(private_read(runtime / ".env") == original, "VAULT_CHANGED_CONCURRENTLY")
    require(hmac.compare_digest(private_read(runtime / "metaapi-token.secret", 4096), candidate), "CANDIDATE_CHANGED")
    env = parse_vault(original)
    require(not hmac.compare_digest(env["METAAPI_TOKEN"].encode(), candidate), "CANDIDATE_ALREADY_ACTIVE")
    backup = Path(tempfile.mkdtemp(prefix="metaapi-rotation-", dir=runtime))
    atomic_private(backup / "previous-token.secret", env["METAAPI_TOKEN"].encode())
    atomic_private(backup / "receipt.json", json.dumps({
        "candidate_sha256": hashlib.sha256(candidate).hexdigest(),
        "created_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "image_tag": env.get("MIDAS_IMAGE_TAG"), "live_enabled": False,
        "account": env.get("METAAPI_ACCOUNT_ID"), "region": env.get("METAAPI_REGION"),
    }).encode())
    require(private_read(runtime / ".env") == original, "VAULT_CHANGED_CONCURRENTLY")
    updated = replace_token(original, candidate.decode())
    try:
        atomic_private(runtime / ".env", updated)
        require(private_read(runtime / ".env") == updated, "INSTALL_VERIFICATION")
    except Exception:
        current = private_read(runtime / ".env")
        if current == updated:
            atomic_private(runtime / ".env", original)
        require(private_read(runtime / ".env") == original, "INSTALL_FAILED_RECOVERY_REQUIRED")
        raise
    return backup


def rollback_token(runtime, backup):
    require(backup.parent == runtime and backup.name.startswith("metaapi-rotation-") and not backup.is_symlink(), "BACKUP_PATH")
    receipt = json.loads(private_read(backup / "receipt.json"))
    raw = private_read(runtime / ".env")
    env = parse_vault(raw)
    require(env.get("METAAPI_ACCOUNT_ID") == receipt["account"] and
            env.get("METAAPI_REGION") == receipt["region"], "ROLLBACK_ACCOUNT_CHANGED")
    active = env["METAAPI_TOKEN"]
    require(hmac.compare_digest(hashlib.sha256(active.encode()).hexdigest(), receipt["candidate_sha256"]), "ROLLBACK_ACTIVE_TOKEN_CHANGED")
    old = private_read(backup / "previous-token.secret", 4096).decode()
    atomic_private(runtime / ".env", replace_token(raw, old))


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install", action="store_true")
    parser.add_argument("--rollback", type=Path)
    args = parser.parse_args()
    require(os.getuid() == 0 and not (args.install and args.rollback), "ROOT_OR_MODE_REQUIRED")
    os.umask(0o077)
    runtime = ROOT / "runtime"
    require(not runtime.is_symlink() and runtime.stat().st_uid == 0 and runtime.stat().st_mode & 0o022 == 0, "RUNTIME_DIRECTORY")
    lock = os.open(runtime / ".metaapi-rotation.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        info = os.fstat(lock)
        require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
                and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        original = private_read(runtime / ".env")
        env = parse_vault(original)
        risk = protected_runtime(env, require_running=not bool(args.rollback))
        if args.rollback:
            rollback_token(runtime, args.rollback)
            print(json.dumps({"status": "PASS_VAULT_ROLLBACK", "services_reload_required": True}))
            return
        candidate = private_read(runtime / "metaapi-token.secret", 4096)
        staging = parse_vault(private_read(ROOT / "staging/runtime/.env"))
        require(not hmac.compare_digest(candidate, staging.get("METAAPI_TOKEN", "").encode()), "STAGING_TOKEN_REUSE")
        report = qualify(env, candidate.decode(), risk)
        # Validate the redacted report before any vault change.
        json.dumps(report, allow_nan=False)
        if args.install:
            protected_runtime(env)
            backup = install_candidate(runtime, original, candidate)
            report.update({"vault_install": "PASS", "backup": str(backup), "services_reload_required": True})
        else:
            report["vault_install"] = "NOT_REQUESTED"
        print(json.dumps(report, allow_nan=False))
    finally:
        os.close(lock)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        code = str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z0-9_]+", str(error)) else type(error).__name__
        print(json.dumps({"status": "BLOCKED", "reason": code, "details_withheld": True}))
        raise SystemExit(1) from None

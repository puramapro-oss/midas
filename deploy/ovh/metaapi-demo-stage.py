#!/usr/bin/env python3
"""Deposit one independently scoped Vantage demo credential; never calls /trade."""
import base64
import contextlib
import datetime as dt
import fcntl
import hmac
import importlib.util
import json
import os
from pathlib import Path
import re
import resource
import stat
import sys
import time
import urllib.error
import urllib.request

if "maintenance" not in globals():
    spec = importlib.util.spec_from_file_location(
        "maintenance", Path(__file__).with_name("metaapi-token-maintenance.py"))
    maintenance = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(maintenance)

PROVISIONING_URL = "https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai/users/current/accounts"
DEMO_FILE = "metaapi-demo.env"


def scoped_account_id(token):
    """Return the sole exact account id without emitting any claim value."""
    maintenance.require(isinstance(token, str) and 10 <= len(token) <= 4096
                        and re.fullmatch(r"[\w-]+\.[\w-]+\.[\w-]+", token, re.ASCII),
                        "TOKEN_FORMAT")
    try:
        raw = base64.urlsafe_b64decode(token.split(".")[1] + "=" * (-len(token.split(".")[1]) % 4))
        claims = json.loads(raw, object_pairs_hook=maintenance.unique_object)
    except (ValueError, UnicodeError):
        raise ValueError("TOKEN_JSON_INVALID") from None
    maintenance.require(isinstance(claims, dict), "TOKEN_JSON_INVALID")
    rules = claims.get("accessRules")
    maintenance.require(isinstance(rules, list) and rules, "ACCESS_RULES_MISSING_OR_INVALID")
    account_ids = set()
    for rule in rules:
        maintenance.require(isinstance(rule, dict), "ACCESS_RULE_SCHEMA_INVALID")
        resources = rule.get("resources")
        maintenance.require(isinstance(resources, list) and resources,
                            "ACCOUNT_RESOURCES_MISSING_OR_INVALID")
        for resource_name in resources:
            parts = resource_name.split(":") if isinstance(resource_name, str) else []
            maintenance.require(len(parts) == 3 and parts[0] == "account" and parts[1]
                                and re.fullmatch(r"[A-Za-z0-9-]{3,128}", parts[2] or ""),
                                "ACCOUNT_SCOPE_NOT_EXCLUSIVE")
            maintenance.require("*" not in parts[2], "ACCOUNT_SCOPE_WILDCARD_FORBIDDEN")
            account_ids.add(parts[2])
    maintenance.require(len(account_ids) == 1, "EXACTLY_ONE_DEMO_ACCOUNT_REQUIRED")
    return next(iter(account_ids))


def provisioning_accounts(token, opener=None):
    opener = opener or urllib.request.build_opener(maintenance.NoRedirect)
    request = urllib.request.Request(PROVISIONING_URL,
                                     headers={"auth-token": token, "Accept": "application/json"})
    try:
        with opener.open(request, timeout=15) as response:
            raw = response.read(2_000_001)
            maintenance.require(response.status == 200 and len(raw) <= 2_000_000,
                                "PROVISIONING_RESPONSE")
            result = json.loads(raw)
    except urllib.error.HTTPError as error:
        raise ValueError(f"METAAPI_HTTP_{error.code}") from None
    except (json.JSONDecodeError, UnicodeError):
        raise ValueError("PROVISIONING_RESPONSE") from None
    maintenance.require(isinstance(result, list), "PROVISIONING_RESPONSE")
    return result


def discover_demo(production, token, accounts, call=maintenance.provider_call):
    # The vault owns the activation boundary. The other two guards are injected
    # into the four containers and are verified against the effective runtime by
    # stage(), rather than incorrectly requiring duplicate vault entries.
    maintenance.require(production.get("LIVE_TRADING_ENABLED") == "false",
                        "PRODUCTION_GUARDS_REQUIRED")
    account_id = scoped_account_id(token)
    maintenance.require(account_id != production.get("METAAPI_ACCOUNT_ID"),
                        "DEMO_ACCOUNT_MUST_DIFFER")
    maintenance.require(not hmac.compare_digest(token, production.get("METAAPI_TOKEN", "")),
                        "DEMO_CREDENTIAL_MUST_DIFFER")
    maintenance.token_claims(token, account_id, time.time())
    matches = [entry for entry in accounts if isinstance(entry, dict) and entry.get("_id") == account_id]
    maintenance.require(len(matches) == 1, "DEMO_NOT_VISIBLE_TO_TOKEN")
    entry = matches[0]
    region = entry.get("region")
    maintenance.require(isinstance(region, str) and re.fullmatch(r"[a-z0-9-]{2,32}", region),
                        "DEMO_REGION_INVALID")
    env = {"METAAPI_ACCOUNT_ID": account_id, "METAAPI_REGION": region}
    account = call(env, token, "/account-information")
    maintenance.require(isinstance(account, dict), "DEMO_ACCOUNT_RESPONSE_INVALID")
    maintenance.require(account.get("type") == "ACCOUNT_TRADE_MODE_DEMO", "DEMO_TYPE_REQUIRED")
    maintenance.require(account.get("platform") == "mt5"
                        and "vantage" in str(account.get("broker", entry.get("broker", ""))).lower(),
                        "DEMO_VANTAGE_MT5_REQUIRED")
    login, server = str(account.get("login", "")), account.get("server")
    maintenance.require(re.fullmatch(r"[0-9]{1,20}", login)
                        and isinstance(server, str) and 1 <= len(server) <= 128
                        and all(32 <= ord(char) < 127 for char in server),
                        "DEMO_TERMINAL_IDENTITY_INVALID")
    maintenance.require(account.get("tradeAllowed") is True and account.get("investorMode") is False,
                        "DEMO_TRADING_ACCESS_UNCONFIRMED")
    positions = call(env, token, "/positions")
    orders = call(env, token, "/orders")
    maintenance.require(isinstance(positions, list) and isinstance(orders, list),
                        "DEMO_STATE_RESPONSE_INVALID")
    maintenance.require(not positions and not orders, "DEMO_ACCOUNT_NOT_EMPTY")
    return {"METAAPI_DEMO_ACCOUNT_ID": account_id, "METAAPI_DEMO_REGION": region,
            "METAAPI_DEMO_TOKEN": token, "METAAPI_DEMO_LOGIN": login,
            "METAAPI_DEMO_SERVER": server, "METAAPI_DEMO_PLATFORM": "mt5"}


def encode_config(config):
    keys = ("METAAPI_DEMO_ACCOUNT_ID", "METAAPI_DEMO_REGION", "METAAPI_DEMO_TOKEN",
            "METAAPI_DEMO_LOGIN", "METAAPI_DEMO_SERVER", "METAAPI_DEMO_PLATFORM")
    maintenance.require(set(config) == set(keys)
                        and all("\n" not in config[key] and "\r" not in config[key] for key in keys),
                        "DEMO_CONFIG_INVALID")
    return ("\n".join(f"{key}={config[key]}" for key in keys) + "\n").encode()


def deposit_once(path, data):
    try:
        descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    except FileExistsError:
        maintenance.require(hmac.compare_digest(maintenance.private_read(path), data),
                            "DEMO_CONFIG_EXISTS_NO_OVERWRITE")
        return "ALREADY_STAGED_IDENTICAL"
    with os.fdopen(descriptor, "wb") as output:
        output.write(data)
        output.flush()
        os.fsync(output.fileno())
    maintenance.require(hmac.compare_digest(maintenance.private_read(path), data),
                        "DEMO_CONFIG_WRITE_VERIFICATION")
    return "STAGED"


@contextlib.contextmanager
def stage_lock(runtime):
    descriptor = os.open(runtime / ".metaapi-demo.lock",
                         os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    try:
        info = os.fstat(descriptor)
        maintenance.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1
                            and info.st_uid == os.getuid() and stat.S_IMODE(info.st_mode) == 0o600,
                            "UNSAFE_LOCK")
        fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
        yield
    finally:
        os.close(descriptor)


def stage(runtime, raw, account_fetch=provisioning_accounts, call=maintenance.provider_call,
          runtime_check=maintenance.protected_runtime):
    production_raw = maintenance.private_read(runtime / ".env")
    production = maintenance.parse_vault(production_raw)
    runtime_check(production)
    maintenance.require(isinstance(raw, bytes) and len(raw) <= 4096, "TOKEN_TOO_LONG")
    try:
        token = raw.decode("ascii")
    except UnicodeError:
        raise ValueError("TOKEN_FORMAT") from None
    candidate_account = scoped_account_id(token)
    maintenance.require(candidate_account != production.get("METAAPI_ACCOUNT_ID"),
                        "DEMO_ACCOUNT_MUST_DIFFER")
    maintenance.require(not hmac.compare_digest(token, production.get("METAAPI_TOKEN", "")),
                        "DEMO_CREDENTIAL_MUST_DIFFER")
    maintenance.token_claims(token, candidate_account, time.time())
    config = discover_demo(production, token, account_fetch(token), call)
    maintenance.require(maintenance.private_read(runtime / ".env") == production_raw,
                        "PRODUCTION_CONFIG_CHANGED_CONCURRENTLY")
    state = deposit_once(runtime / DEMO_FILE, encode_config(config))
    return {"status": "PASS_DEMO_CONFIG_STAGED", "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
            "deposit": state, "platform": "mt5", "type": "ACCOUNT_TRADE_MODE_DEMO",
            "distinct_account_and_credential": True, "account_scope_exact": True,
            "reader_writer_claims": True, "trade_allowed": True, "investor_mode": False,
            "positions": 0, "orders": 0, "provider_read_requests": 4,
            "trade_endpoint_calls": 0, "production_config_writes": 0, "secret_values_emitted": 0}


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    maintenance.require(os.getuid() == 0, "ROOT_REQUIRED")
    runtime = maintenance.ROOT / "runtime"
    maintenance.require(not runtime.is_symlink() and runtime.stat().st_uid == 0
                        and runtime.stat().st_mode & 0o022 == 0, "RUNTIME_DIRECTORY")
    with stage_lock(runtime):
        report = stage(runtime, sys.stdin.buffer.read(4097))
    print(json.dumps(report, allow_nan=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        reason = str(error) if isinstance(error, ValueError) and re.fullmatch(
            r"[A-Z][A-Z0-9_]{1,96}", str(error)) else "DEMO_STAGING_FAILED"
        print(json.dumps({"status": "BLOCKED", "reason": reason,
                          "trade_endpoint_calls": 0, "production_config_writes": 0,
                          "secret_values_emitted": 0}), file=sys.stderr)
        raise SystemExit(2)

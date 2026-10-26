#!/usr/bin/env python3
"""Read-only demo identity gate. No orders, installation, fallback or activation."""
import importlib.util
import json
import os
from pathlib import Path
import re
import resource
import sys
import time

sys.dont_write_bytecode = True
module_spec = importlib.util.spec_from_file_location(
    "midas_metaapi_maintenance", Path(__file__).with_name("metaapi-token-maintenance.py"))
maintenance = importlib.util.module_from_spec(module_spec)
module_spec.loader.exec_module(maintenance)

DEMO_KEYS = frozenset(("METAAPI_DEMO_ACCOUNT_ID", "METAAPI_DEMO_REGION",
                      "METAAPI_DEMO_TOKEN", "METAAPI_DEMO_LOGIN", "METAAPI_DEMO_SERVER",
                      "METAAPI_DEMO_PLATFORM"))


def parse_demo(raw):
    values = {}
    for line in raw.decode().splitlines():
        if not line or line.startswith("#"):
            continue
        maintenance.require("=" in line, "DEMO_CONFIG_INVALID")
        name, value = line.split("=", 1)
        maintenance.require(name in DEMO_KEYS and name not in values and value,
                            "DEMO_CONFIG_INVALID")
        values[name] = value
    maintenance.require(values.keys() == DEMO_KEYS, "DEMO_CONFIG_INCOMPLETE")
    maintenance.require(re.fullmatch(r"[A-Za-z0-9-]{3,128}", values["METAAPI_DEMO_ACCOUNT_ID"])
                        and re.fullmatch(r"[a-z0-9-]{2,32}", values["METAAPI_DEMO_REGION"]),
                        "DEMO_ACCOUNT_CONFIGURATION")
    maintenance.require(re.fullmatch(r"[0-9]{1,20}", values["METAAPI_DEMO_LOGIN"])
                        and len(values["METAAPI_DEMO_SERVER"]) <= 128
                        and all(32 <= ord(c) < 127 for c in values["METAAPI_DEMO_SERVER"]),
                        "DEMO_IDENTITY_CONFIGURATION")
    maintenance.require(values["METAAPI_DEMO_PLATFORM"] in ("mt4", "mt5"),
                        "DEMO_PLATFORM_CONFIGURATION")
    return values


def inspect_demo(production, demo, call=maintenance.provider_call):
    """Credentials are validated before any request; only the demo is queried."""
    maintenance.require(production.get("LIVE_TRADING_ENABLED") == "false",
                        "PRODUCTION_GUARDS_REQUIRED")
    maintenance.require(demo["METAAPI_DEMO_ACCOUNT_ID"] != production["METAAPI_ACCOUNT_ID"],
                        "DEMO_ACCOUNT_MUST_DIFFER")
    maintenance.require(demo["METAAPI_DEMO_TOKEN"] != production["METAAPI_TOKEN"],
                        "DEMO_CREDENTIAL_MUST_DIFFER")
    maintenance.token_claims(demo["METAAPI_DEMO_TOKEN"], demo["METAAPI_DEMO_ACCOUNT_ID"], time.time())
    env = {"METAAPI_ACCOUNT_ID": demo["METAAPI_DEMO_ACCOUNT_ID"],
           "METAAPI_REGION": demo["METAAPI_DEMO_REGION"]}
    token = demo["METAAPI_DEMO_TOKEN"]
    account = call(env, token, "/account-information")
    maintenance.require(isinstance(account, dict), "DEMO_ACCOUNT_RESPONSE_INVALID")
    maintenance.require(account.get("type") == "ACCOUNT_TRADE_MODE_DEMO", "DEMO_TYPE_REQUIRED")
    maintenance.require(account.get("platform") == demo["METAAPI_DEMO_PLATFORM"]
                        and "vantage" in str(account.get("broker", "")).lower(),
                        "DEMO_VANTAGE_PLATFORM_REQUIRED")
    maintenance.require(str(account.get("login")) == demo["METAAPI_DEMO_LOGIN"]
                        and account.get("server") == demo["METAAPI_DEMO_SERVER"],
                        "DEMO_TERMINAL_IDENTITY_MISMATCH")
    maintenance.require(account.get("tradeAllowed") is True and account.get("investorMode") is False,
                        "DEMO_TRADING_ACCESS_UNCONFIRMED")
    positions = call(env, token, "/positions")
    orders = call(env, token, "/orders")
    maintenance.require(isinstance(positions, list) and isinstance(orders, list),
                        "DEMO_STATE_RESPONSE_INVALID")
    maintenance.require(not positions and not orders, "DEMO_ACCOUNT_NOT_EMPTY")
    return {"status": "PASS_DEMO_IDENTITY_ONLY", "account_type": "ACCOUNT_TRADE_MODE_DEMO",
            "platform": demo["METAAPI_DEMO_PLATFORM"],
            "distinct_account_and_credential": True, "terminal_identity_matches": True,
            "account_scoped_claims": True, "positions": 0, "orders": 0,
            "provider_requests": 3, "real_account_requests": 0, "trade_endpoint_calls": 0,
            "margin_and_market": "NOT_TESTED", "execution": "NOT_TESTED",
            "production_activation": "BLOCKED"}


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    try:
        maintenance.require(os.getuid() == 0, "ROOT_REQUIRED")
        demo_path = maintenance.ROOT / "runtime/metaapi-demo.env"
        if not demo_path.exists():
            print(json.dumps({"status": "BLOCKED", "reason": "DEMO_CONFIG_NOT_DEPOSITED",
                              "provider_requests": 0, "trade_endpoint_calls": 0, "writes": 0}))
            return 2
        production = maintenance.parse_vault(
            maintenance.private_read(maintenance.ROOT / "runtime/.env"))
        maintenance.protected_runtime(production)
        demo = parse_demo(maintenance.private_read(demo_path))
        result = inspect_demo(production, demo)
        print(json.dumps({**result, "writes": 0}))
        return 0
    except Exception as error:
        # No arbitrary exception text, token, login, server or provider body.
        reason = str(error) if isinstance(error, ValueError) and re.fullmatch(
            r"[A-Z][A-Z0-9_]{1,96}", str(error)) else "DEMO_CHECK_FAILED"
        print(json.dumps({"status": "BLOCKED", "reason": reason,
                          "trade_endpoint_calls": 0, "writes": 0}))
        return 2


if __name__ == "__main__":
    raise SystemExit(main())

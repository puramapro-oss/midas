"""OVH-only catalogue qualification. The rotation module is injected in memory.

No order endpoint exists in this transport. No credentials or account balances
leave the process. Provider data is projected onto an explicit public allowlist.
"""
import datetime as dt
import fcntl
import hmac
import json
import math
import os
import re
import resource
import stat
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

SPEC_NUMBERS = ("tickSize", "minVolume", "maxVolume", "volumeStep", "contractSize",
                "point", "digits", "stopsLevel", "freezeLevel")
SPEC_ENUMS = ("profitCurrency", "baseCurrency", "marginCurrency", "tradeMode",
              "priceCalculationMode", "executionMode", "orderGTCMode")
SPEC_ARRAYS = ("allowedOrderTypes", "fillingModes", "allowedExpirationModes")
RISK_FIELDS = ("max_order_notional", "max_exposure", "max_daily_loss", "max_open_positions",
               "max_leverage", "max_data_age_ms", "max_spread_bps", "max_slippage_bps")


def emit(value):
    print(json.dumps(value, allow_nan=False), flush=True)


def code(error):
    return str(error) if isinstance(error, ValueError) and re.fullmatch(r"[A-Z0-9_]+", str(error)) else type(error).__name__


def safe_spec(raw, symbol):
    rotation.require(isinstance(raw, dict) and raw.get("symbol") == symbol, "SPEC_IDENTITY")
    result = {"symbol": symbol}
    for field in SPEC_NUMBERS:
        value = raw.get(field)
        result[field] = value if rotation.finite(value, False) else None
    for field in SPEC_ENUMS:
        value = raw.get(field)
        result[field] = value if isinstance(value, str) and re.fullmatch(r"[A-Z0-9_]{1,64}", value) else None
    for field in SPEC_ARRAYS:
        value = raw.get(field)
        result[field] = value if isinstance(value, list) and len(value) <= 32 and all(
            isinstance(item, str) and re.fullmatch(r"[A-Z0-9_]{1,64}", item) for item in value) else []
    return result


def market_review(spec, quote, env, risk):
    now = dt.datetime.now(dt.timezone.utc)
    result = rotation.quote_review(spec["symbol"], spec, quote, env, risk, now)
    symbol = spec["symbol"]
    result.update({
        "observed_at": now.isoformat(),
        "bid": quote["bid"], "ask": quote["ask"],
        "midas_symbol_compatible": re.fullmatch(r"[A-Z0-9._:-]{1,32}", symbol) is not None,
        "volume_grid_valid": spec["minVolume"] <= spec["maxVolume"]
            and abs(spec["minVolume"] / spec["volumeStep"] - round(spec["minVolume"] / spec["volumeStep"])) <= 1e-8,
        "tick_and_freeze_valid": rotation.finite(spec["tickSize"]) and rotation.finite(spec["freezeLevel"], False),
        "profit_currency_usd": spec["profitCurrency"] == "USD",
        "guaranteed_stop": False,
        "demo_execution_tested": False,
    })
    fields = ("fresh", "notional_within_limit", "spread_within_limit", "estimated_slippage_within_limit",
              "market_orders_declared_supported", "full_trading_mode_declared", "sl_tp_declared_supported",
              "midas_symbol_compatible", "volume_grid_valid", "tick_and_freeze_valid", "profit_currency_usd")
    result["market_blockers"] = [field for field in fields if result[field] is not True]
    if result["minimum_stop_distance"] is None:
        result["market_blockers"].append("stop_distance_unknown")
    result["market_sample_pass"] = not result["market_blockers"]
    return result


class CatalogReadOnly:
    def __init__(self, env, token):
        self.env, self.token, self.symbols = env, token, set()
        self.calls, self.credits, self.next_call = 0, 0, 0.0
        self.stopped = False
        rotation.require(re.fullmatch(r"[a-zA-Z0-9-]{3,128}", env["METAAPI_ACCOUNT_ID"])
                         and re.fullmatch(r"[a-z0-9-]{2,32}", env["METAAPI_REGION"]), "ACCOUNT_CONFIGURATION")

    def read(self, operation, symbol=None, body=None):
        rotation.require(not self.stopped, "CATALOG_STOPPED")
        paths = {"catalog": "/symbols", "account": "/account-information", "positions": "/positions", "orders": "/orders"}
        if operation in ("specification", "current-price", "margin"):
            rotation.require(symbol in self.symbols, "SYMBOL_NOT_IN_CATALOG")
            path = "/calculate-margin" if operation == "margin" else f"/symbols/{urllib.parse.quote(symbol, safe='')}/{operation}"
        else:
            rotation.require(operation in paths, "ENDPOINT_FORBIDDEN")
            path = paths[operation]
        rotation.require((operation == "margin") == (body is not None), "METHOD_FORBIDDEN")
        if body is not None:
            rotation.require(set(body) == {"symbol", "type", "volume", "openPrice"}
                             and body["symbol"] == symbol and body["type"] in ("ORDER_TYPE_BUY", "ORDER_TYPE_SELL")
                             and rotation.finite(body["volume"]) and rotation.finite(body["openPrice"]), "MARGIN_INPUT")
        cost = 500 if operation == "catalog" else 50  # Conservative allowance for margin too.
        rotation.require(self.credits + cost <= 17000, "CATALOG_CREDIT_BUDGET")
        time.sleep(max(0, self.next_call - time.monotonic()))
        self.next_call = time.monotonic() + 0.65
        self.credits += cost
        self.calls += 1
        base = f'https://mt-client-api-v1.{self.env["METAAPI_REGION"]}.agiliumtrade.ai/users/current/accounts/{self.env["METAAPI_ACCOUNT_ID"]}'
        request = urllib.request.Request(base + path,
            data=json.dumps(body).encode() if body is not None else None,
            headers={"auth-token": self.token, "Accept": "application/json", "Content-Type": "application/json"})
        started = time.monotonic()
        try:
            with urllib.request.build_opener(rotation.NoRedirect).open(request, timeout=15) as response:
                raw = response.read(2_000_001)
                rotation.require(response.status == 200 and len(raw) <= 2_000_000, "RESPONSE_SIZE_OR_STATUS")
                result = json.loads(raw)
            emit({"event": "request", "operation": operation, "symbol": symbol, "http": 200,
                  "elapsed_ms": round((time.monotonic() - started) * 1000), "estimated_credits": self.credits})
            if operation == "catalog":
                emit({"event": "catalog_schema_diagnostic", "is_list": isinstance(result, list),
                      "count": len(result) if isinstance(result, list) else None,
                      "string_count": sum(isinstance(s, str) for s in result) if isinstance(result, list) else None,
                      "unsupported_char_codes": sorted({ord(c) for s in result if isinstance(s, str) for c in s
                          if not re.fullmatch(r"[A-Za-z0-9#._-]", c)}) if isinstance(result, list) else [],
                      "max_symbol_length": max((len(s) for s in result if isinstance(s, str)), default=0) if isinstance(result, list) else None,
                      "duplicate_strings": len(result) - len(set(s for s in result if isinstance(s, str))) if isinstance(result, list) else None})
                rotation.require(isinstance(result, list) and 0 < len(result) <= 2000 and len(result) == len(set(result))
                    and all(isinstance(s, str) and re.fullmatch(r"[A-Za-z0-9#.&+_-]{1,64}", s) for s in result), "CATALOG_SCHEMA")
                self.symbols = set(result)
            return result
        except urllib.error.HTTPError as error:
            if error.code in (401, 403, 429):
                self.stopped = True
            raise ValueError(f"METAAPI_HTTP_{error.code}") from None


def main():
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    rotation.require(os.getuid() == 0, "ROOT_REQUIRED")
    os.umask(0o077)
    runtime = rotation.ROOT / "runtime"
    lock = os.open(runtime / ".metaapi-rotation.lock", os.O_RDWR | os.O_NOFOLLOW)
    try:
        info = os.fstat(lock)
        rotation.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
                         and stat.S_IMODE(info.st_mode) == 0o600, "LOCK_UNSAFE")
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        original = rotation.private_read(runtime / ".env")
        env = rotation.parse_vault(original)
        candidate = rotation.private_read(runtime / "metaapi-token.secret", 4096)
        stage = rotation.parse_vault(rotation.private_read(rotation.ROOT / "staging/runtime/.env"))
        rotation.require(not hmac.compare_digest(candidate, stage["METAAPI_TOKEN"].encode()), "STAGING_REUSE")
        rotation.protected_runtime(env)
        claims = rotation.token_claims(candidate.decode(), env["METAAPI_ACCOUNT_ID"], time.time())
        sql = "SELECT row_to_json(r) FROM (SELECT " + ",".join(RISK_FIELDS) + \
            f", emergency_stop FROM midas.user_risk_settings WHERE user_id='{rotation.OWNER}' AND provider='metaapi') r;"
        risk = json.loads(subprocess.check_output(["docker", "exec", "purama-midas-supabase-db-production",
            "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-c", sql], text=True))
        limits = {field: min(float(risk[field]), float(env["MIDAS_VANTAGE_RISK_" + field.upper()])) for field in RISK_FIELDS}
        rotation.require(all(rotation.finite(value) for value in limits.values()), "RISK_INVALID")
        emit({"event": "guards", "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(), "claims": claims,
              "effective_limits": limits, "emergency_stop": risk["emergency_stop"],
              "staging_same_account_as_production": stage.get("METAAPI_ACCOUNT_ID") == env["METAAPI_ACCOUNT_ID"],
              "demo_named_config_fields": sorted(k for k in env if ("METAAPI" in k or "VANTAGE" in k) and "DEMO" in k),
              "token_already_active": hmac.compare_digest(candidate.decode(), env["METAAPI_TOKEN"])})
        client = CatalogReadOnly(env, candidate.decode())
        account = client.read("account")
        rotation.require(account.get("type") == "ACCOUNT_TRADE_MODE_REAL" and account.get("platform") == "mt4"
                         and account.get("currency") == "USD" and account.get("tradeAllowed") is True
                         and account.get("investorMode") is False, "ACCOUNT_NOT_EXPECTED")
        emit({"event": "account", "type": "REAL", "platform": "MT4", "currency": "USD",
              "trade_allowed": True, "investor_mode": False, "demo_execution_available": False})
        catalog = sorted(client.read("catalog"))
        emit({"event": "catalog", "symbols": catalog, "count": len(catalog)})
        specs = {}
        for symbol in catalog:
            if not re.fullmatch(r"[A-Z0-9._:-]{1,32}", symbol):
                emit({"event": "static_blocker", "symbol": symbol, "reason": "MIDAS_SYMBOL_FORMAT_UNSUPPORTED"})
                continue
            try:
                spec = safe_spec(client.read("specification", symbol), symbol)
                specs[symbol] = spec
                emit({"event": "specification", **spec})
            except Exception as error:
                emit({"event": "specification_error", "symbol": symbol, "reason": code(error)})
                if client.stopped or str(error) == "CATALOG_CREDIT_BUDGET":
                    break
        reviews = []
        # USD-only is the deployed server's explicit risk-currency boundary.
        # Prefer symbols accepted by the existing execution request validator.
        eligible_currency = [s for s in specs if specs[s]["profitCurrency"] == "USD"]
        eligible_currency.sort(key=lambda s: (not bool(re.fullmatch(r"[A-Z0-9._:-]{1,32}", s)), s))
        for symbol in eligible_currency:
            if client.stopped:
                break
            try:
                price = client.read("current-price", symbol)
                row = market_review(specs[symbol], price, env, risk)
                if row["market_sample_pass"]:
                    margins = {}
                    for side in ("BUY", "SELL"):
                        result = client.read("margin", symbol, {"symbol": symbol, "type": f"ORDER_TYPE_{side}",
                            "volume": specs[symbol]["minVolume"], "openPrice": price["ask"]})
                        rotation.require(isinstance(result, dict) and rotation.finite(result.get("margin"), False), "MARGIN_INVALID")
                        margins[side] = {"required_usd": result["margin"],
                            "free_margin_sufficient": rotation.finite(account.get("freeMargin"), False)
                                and account["freeMargin"] > result["margin"]}
                    row["margins"] = margins
                    row["market_and_margin_sample_pass"] = all(v["free_margin_sufficient"] for v in margins.values())
                reviews.append(row)
                emit({"event": "market_review", **row})
            except Exception as error:
                emit({"event": "quote_or_margin_error", "symbol": symbol, "reason": code(error)})
                if str(error) == "CATALOG_CREDIT_BUDGET":
                    break
        rotation.require(rotation.private_read(runtime / ".env") == original, "VAULT_CHANGED")
        rotation.require(rotation.private_read(runtime / "metaapi-token.secret", 4096) == candidate, "CANDIDATE_CHANGED")
        rotation.protected_runtime(env)
        emit({"event": "summary", "catalog_count": len(catalog), "specifications_checked": len(specs),
              "usd_symbols": len(eligible_currency), "quote_reviews": len(reviews),
              "market_margin_pass": [r["symbol"] for r in reviews if r.get("market_and_margin_sample_pass")],
              "provider_calls": client.calls, "estimated_credits": client.credits,
              "trade_endpoint_calls": 0, "vault_unchanged": True, "candidate_unchanged": True, "guards_preserved": True})
    finally:
        os.close(lock)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        emit({"event": "fatal", "status": "BLOCKED", "reason": code(error), "details_withheld": True})
        raise SystemExit(1) from None

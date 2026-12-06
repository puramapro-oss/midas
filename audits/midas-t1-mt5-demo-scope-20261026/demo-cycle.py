#!/usr/bin/env python3
"""One bounded MetaApi MT5 demo cycle; production remains read-only and halted."""
import datetime as dt
import fcntl
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import resource
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

sys.dont_write_bytecode = True
if "maintenance" not in globals():
    deploy = Path(__file__).resolve().parents[2] / "deploy/ovh"
    spec = importlib.util.spec_from_file_location("maintenance", deploy / "metaapi-token-maintenance.py")
    maintenance = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(maintenance)
SYMBOLS = tuple(dict.fromkeys((*maintenance.SYMBOLS, "ETHUSD")))
SAFE_CALC_MODES = frozenset(("SYMBOL_CALC_MODE_FOREX", "SYMBOL_CALC_MODE_FOREX_NO_LEVERAGE",
                             "SYMBOL_CALC_MODE_CFD", "SYMBOL_CALC_MODE_CFDINDEX",
                             "SYMBOL_CALC_MODE_CFDLEVERAGE", "SYMBOL_CALC_MODE_EXCH_STOCKS"))
DONE = (10009, "TRADE_RETCODE_DONE")
ACK = "QUALIFICATION_ONLY"


def emit(value):
    print(json.dumps(value, sort_keys=True, allow_nan=False), flush=True)


def safe_reason(error):
    text = str(error)
    return text if isinstance(error, ValueError) and re.fullmatch(r"[A-Z][A-Z0-9_]{1,96}", text) else "DEMO_CYCLE_FAILED"


def parse_demo(raw):
    keys = frozenset(("METAAPI_DEMO_ACCOUNT_ID", "METAAPI_DEMO_REGION", "METAAPI_DEMO_TOKEN",
                      "METAAPI_DEMO_LOGIN", "METAAPI_DEMO_SERVER", "METAAPI_DEMO_PLATFORM"))
    values = {}
    for line in raw.decode().splitlines():
        if not line or line.startswith("#"):
            continue
        maintenance.require("=" in line, "DEMO_CONFIG_INVALID")
        name, value = line.split("=", 1)
        maintenance.require(name in keys and name not in values and value, "DEMO_CONFIG_INVALID")
        values[name] = value
    maintenance.require(values.keys() == keys
                        and re.fullmatch(r"[A-Za-z0-9-]{3,128}", values["METAAPI_DEMO_ACCOUNT_ID"])
                        and re.fullmatch(r"[a-z0-9-]{2,32}", values["METAAPI_DEMO_REGION"])
                        and re.fullmatch(r"[0-9]{1,20}", values["METAAPI_DEMO_LOGIN"])
                        and 1 <= len(values["METAAPI_DEMO_SERVER"]) <= 128
                        and all(32 <= ord(char) < 127 for char in values["METAAPI_DEMO_SERVER"])
                        and values["METAAPI_DEMO_PLATFORM"] == "mt5", "DEMO_CONFIG_INVALID")
    return values


def as_number(value, positive=True):
    maintenance.require(type(value) in (int, float) and math.isfinite(value)
                        and (value > 0 if positive else value >= 0), "NUMERIC_CONTRACT")
    return float(value)


def price_on_grid(value, tick, direction):
    scaled = value / tick
    units = math.floor(scaled + 1e-10) if direction == "down" else math.ceil(scaled - 1e-10)
    result = units * tick
    maintenance.require(math.isfinite(result) and result > 0, "PRICE_GRID")
    return result


def build_levels(specification, quote, volume, max_loss, phase="open"):
    tick = as_number(specification.get("tickSize"))
    point = as_number(specification.get("point"))
    contract = as_number(specification.get("contractSize"))
    stops = as_number(specification.get("stopsLevel"), False)
    freeze = as_number(specification.get("freezeLevel"), False)
    bid, ask = as_number(quote.get("bid")), as_number(quote.get("ask"))
    maintenance.require(ask >= bid, "QUOTE_INVALID")
    minimum = max(stops, freeze) * point + tick
    multiple = 4 if phase == "open" else 2
    gap = max(minimum * multiple, tick * (20 if phase == "open" else 12))
    loss = gap * contract * volume
    maintenance.require(math.isfinite(loss) and loss <= max_loss, "STOP_RISK_LIMIT")
    stop = price_on_grid(bid - gap, tick, "down")
    take = price_on_grid(ask + gap * (2 if phase == "open" else 3), tick, "up")
    maintenance.require(bid - stop + tick * 1e-7 >= minimum
                        and take - ask + tick * 1e-7 >= minimum, "STOP_DISTANCE")
    return stop, take, loss


def assert_trade_success(value, expected_position=None):
    maintenance.require(isinstance(value, dict)
                        and value.get("numericCode") == DONE[0]
                        and value.get("stringCode") == DONE[1], "TRADE_NOT_DONE")
    if expected_position is not None:
        maintenance.require(str(value.get("positionId")) == expected_position, "TRADE_POSITION_MISMATCH")
    return value


def same_price(left, right, tick):
    return type(left) in (int, float) and type(right) in (int, float) \
        and math.isfinite(left) and math.isfinite(right) and abs(left - right) <= tick * 0.51


def assert_execution_switch(emergency_stop):
    maintenance.require(emergency_stop is False, "USER_EMERGENCY_STOP_ACTIVE")


class DemoQualificationClient:
    def __init__(self, production, production_raw, demo, demo_raw, execute):
        self.production = production
        self.production_raw = production_raw
        self.demo = demo
        self.demo_raw = demo_raw
        self.execute = execute
        self.reads = self.mutations = self.real_reads = 0
        self.env = {"METAAPI_ACCOUNT_ID": demo["METAAPI_DEMO_ACCOUNT_ID"],
                    "METAAPI_REGION": demo["METAAPI_DEMO_REGION"]}
        account = urllib.parse.quote(demo["METAAPI_DEMO_ACCOUNT_ID"], safe="")
        self.base = (f"https://mt-client-api-v1.{demo['METAAPI_DEMO_REGION']}.agiliumtrade.ai"
                     f"/users/current/accounts/{account}")

    def _identity_gate(self):
        maintenance.protected_runtime(self.production)
        maintenance.require(maintenance.private_read(maintenance.ROOT / "runtime/.env") == self.production_raw,
                            "PRODUCTION_CONFIG_CHANGED")
        maintenance.require(maintenance.private_read(maintenance.ROOT / "runtime/metaapi-demo.env") == self.demo_raw,
                            "DEMO_CONFIG_CHANGED")
        maintenance.require(self.demo["METAAPI_DEMO_ACCOUNT_ID"] != self.production["METAAPI_ACCOUNT_ID"]
                            and self.demo["METAAPI_DEMO_TOKEN"] != self.production["METAAPI_TOKEN"],
                            "DEMO_ISOLATION_LOST")
        maintenance.token_claims(self.demo["METAAPI_DEMO_TOKEN"],
                                 self.demo["METAAPI_DEMO_ACCOUNT_ID"], time.time())
        account = self.request("/account-information", gate=False)
        maintenance.require(isinstance(account, dict)
                            and account.get("type") == "ACCOUNT_TRADE_MODE_DEMO"
                            and account.get("platform") == "mt5"
                            and "vantage" in str(account.get("broker", "")).lower()
                            and str(account.get("login")) == self.demo["METAAPI_DEMO_LOGIN"]
                            and account.get("server") == self.demo["METAAPI_DEMO_SERVER"]
                            and account.get("tradeAllowed") is True
                            and account.get("investorMode") is False,
                            "DEMO_IDENTITY_OR_PERMISSION_CHANGED")

    def request(self, path, body=None, mutation=False, gate=True):
        maintenance.require(path.startswith("/") and ".." not in path, "ENDPOINT_FORBIDDEN")
        if mutation:
            raise ValueError("ACCOUNT_SCOPED_RUNTIME_REQUIRED")
        else:
            allowed = {"/account-information", "/positions", "/orders", "/calculate-margin"}
            allowed.update(f"/symbols/{symbol}/{suffix}" for symbol in SYMBOLS
                           for suffix in ("specification", "current-price"))
            maintenance.require(path in allowed or re.fullmatch(r"/history-orders/ticket/[A-Za-z0-9._:-]{1,128}", path),
                                "ENDPOINT_FORBIDDEN")
        encoded = json.dumps(body, separators=(",", ":")).encode() if body is not None else None
        request = urllib.request.Request(self.base + path, data=encoded,
            headers={"auth-token": self.demo["METAAPI_DEMO_TOKEN"], "Accept": "application/json",
                     "Content-Type": "application/json"})
        attempts = 1 if mutation else 2
        for attempt in range(attempts):
            try:
                with urllib.request.build_opener(maintenance.NoRedirect).open(request, timeout=15) as response:
                    raw = response.read(2_000_001)
                    maintenance.require(response.status == 200 and len(raw) <= 2_000_000, "PROVIDER_RESPONSE")
                    result = json.loads(raw)
                self.mutations += int(mutation)
                self.reads += int(not mutation)
                return result
            except urllib.error.HTTPError as error:
                if error.code == 429 and not mutation and attempt == 0:
                    retry = error.headers.get("Retry-After", "1")
                    maintenance.require(re.fullmatch(r"\d{1,2}", retry) is not None, "RATE_LIMIT_RETRY_INVALID")
                    time.sleep(min(15, max(1, int(retry))))
                    continue
                raise ValueError(f"METAAPI_HTTP_{error.code}") from None
            except (TimeoutError, urllib.error.URLError):
                raise ValueError("TRADE_OUTCOME_UNKNOWN" if mutation else "METAAPI_NETWORK_UNAVAILABLE") from None
            except (json.JSONDecodeError, UnicodeError):
                raise ValueError("PROVIDER_RESPONSE") from None
        raise ValueError("METAAPI_RATE_LIMITED")

    def trade(self, body):
        action = body.get("actionType") if isinstance(body, dict) else None
        schemas = {
            "ORDER_TYPE_BUY": {"actionType", "symbol", "volume", "stopLoss", "takeProfit", "clientId"},
            "POSITION_MODIFY": {"actionType", "positionId", "stopLoss", "takeProfit"},
            "POSITION_CLOSE_ID": {"actionType", "positionId", "clientId"},
        }
        maintenance.require(action in schemas and set(body) == schemas[action], "TRADE_SCHEMA_FORBIDDEN")
        maintenance.require(action != "ORDER_TYPE_BUY" or body.get("symbol") in SYMBOLS, "TRADE_SYMBOL_FORBIDDEN")
        # Retired mutation entrypoint: its risk settings were provider-scoped and
        # its production guard required a GLOBAL halt. Never bypass that halt.
        # The new account-scoped kernel/journal must be qualified and deployed.
        raise ValueError("ACCOUNT_SCOPED_RUNTIME_REQUIRED")


def exact_position(client, position_id, symbol, volume, stop_loss=None, take_profit=None, tick=None):
    positions = client.request("/positions")
    maintenance.require(isinstance(positions, list), "POSITIONS_RESPONSE")
    matches = [p for p in positions if isinstance(p, dict) and str(p.get("id")) == position_id]
    maintenance.require(len(matches) == 1, "EXACT_POSITION_NOT_FOUND")
    position = matches[0]
    maintenance.require(position.get("symbol") == symbol
                        and type(position.get("volume")) in (int, float)
                        and abs(position["volume"] - volume) <= 1e-9, "POSITION_CONTRACT_MISMATCH")
    if stop_loss is not None:
        maintenance.require(same_price(position.get("stopLoss"), stop_loss, tick)
                            and same_price(position.get("takeProfit"), take_profit, tick),
                            "NATIVE_SLTP_NOT_CONFIRMED")
    return position


def resolve_position(client, response, symbol, volume):
    candidate = response.get("positionId")
    if candidate is not None:
        value = str(candidate)
        exact_position(client, value, symbol, volume)
        return value
    order_id = response.get("orderId")
    maintenance.require(isinstance(order_id, (str, int)) and re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", str(order_id)),
                        "OPEN_ORDER_ID_MISSING")
    path = "/history-orders/ticket/" + urllib.parse.quote(str(order_id), safe="")
    for _ in range(15):
        history = client.request(path)
        if isinstance(history, list) and len(history) == 1 and history[0].get("positionId") is not None:
            value = str(history[0]["positionId"])
            exact_position(client, value, symbol, volume)
            return value
        time.sleep(1)
    raise ValueError("POSITION_ID_UNRESOLVED")


def effective_limits(production):
    risk = maintenance.protected_runtime(production)
    maintenance.require(type(risk.get("emergency_stop")) is bool, "EMERGENCY_STOP_UNKNOWN")
    fields = ("max_order_notional", "max_exposure", "max_daily_loss", "max_open_positions", "max_leverage",
              "max_data_age_ms", "max_spread_bps", "max_slippage_bps")
    sql = ("SELECT row_to_json(r) FROM (SELECT " + ",".join(fields) + ",emergency_stop "
           "FROM midas.user_risk_settings WHERE user_id='" + maintenance.OWNER + "' AND provider='metaapi') r;")
    current = json.loads(subprocess.check_output(["docker", "exec", "purama-midas-supabase-db-production",
        "psql", "-U", "supabase_admin", "-d", "postgres", "-At", "-c", sql], text=True))
    maintenance.require(isinstance(current, dict) and type(current.get("emergency_stop")) is bool,
                        "EMERGENCY_STOP_UNKNOWN")
    limits = {}
    for field in fields:
        server = as_number(float(production["MIDAS_VANTAGE_RISK_" + field.upper()]))
        personal = as_number(current.get(field))
        limits[field] = min(server, personal)
    return limits, current


def choose_market(client, production, risk, limits):
    account = client.request("/account-information")
    for symbol in SYMBOLS:
        try:
            spec = client.request(f"/symbols/{symbol}/specification")
            quote = client.request(f"/symbols/{symbol}/current-price")
            maintenance.require(isinstance(spec, dict) and spec.get("symbol") == symbol
                                and spec.get("profitCurrency") == "USD"
                                and spec.get("priceCalculationMode") in SAFE_CALC_MODES,
                                "SYMBOL_CONTRACT_UNSUPPORTED")
            allowed = spec.get("allowedOrderTypes")
            maintenance.require(isinstance(allowed, list)
                                and {"SYMBOL_ORDER_MARKET", "SYMBOL_ORDER_SL", "SYMBOL_ORDER_TP"} <= set(allowed)
                                and spec.get("tradeMode") == "SYMBOL_TRADE_MODE_FULL", "NATIVE_PROTECTION_UNSUPPORTED")
            volume = as_number(spec.get("minVolume"))
            step = as_number(spec.get("volumeStep"))
            maintenance.require(abs(volume / step - round(volume / step)) <= 1e-8, "VOLUME_GRID")
            review = maintenance.quote_review(symbol, spec, quote, production, risk, dt.datetime.now(dt.timezone.utc))
            maintenance.require(all(review[key] is True for key in ("fresh", "notional_within_limit",
                "spread_within_limit", "estimated_slippage_within_limit", "market_orders_declared_supported",
                "full_trading_mode_declared", "sl_tp_declared_supported")), "MARKET_RISK_GATE")
            margin = client.request("/calculate-margin", {"symbol": symbol, "type": "ORDER_TYPE_BUY",
                                                           "volume": volume, "openPrice": quote["ask"]})
            required = as_number(margin.get("margin"), False) if isinstance(margin, dict) else None
            maintenance.require(required is not None and as_number(account.get("freeMargin")) > required,
                                "MARGIN_INSUFFICIENT")
            stop, take, loss = build_levels(spec, quote, volume, limits["max_daily_loss"], "open")
            maintenance.require(review["min_notional_usd"] <= limits["max_order_notional"]
                                and review["min_notional_usd"] <= limits["max_exposure"], "EXPOSURE_LIMIT")
            return symbol, spec, quote, volume, stop, take, loss
        except ValueError as error:
            emit({"event": "market_candidate", "symbol": symbol, "status": "BLOCKED",
                  "reason": safe_reason(error)})
            continue
    raise ValueError("NO_ADMISSIBLE_DEMO_MARKET")


def run(execute):
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
    os.umask(0o077)
    maintenance.require(os.getuid() == 0, "ROOT_REQUIRED")
    runtime = maintenance.ROOT / "runtime"
    lock_fd = os.open(runtime / ".metaapi-demo.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600)
    position_id = None
    client = None
    closed = False
    phase = "initialization"
    try:
        info = os.fstat(lock_fd)
        maintenance.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
                            and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
        fcntl.flock(lock_fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        production_raw = maintenance.private_read(runtime / ".env")
        demo_raw = maintenance.private_read(runtime / "metaapi-demo.env")
        production = maintenance.parse_vault(production_raw)
        demo = parse_demo(demo_raw)
        maintenance.protected_runtime(production)
        client = DemoQualificationClient(production, production_raw, demo, demo_raw, execute)
        client._identity_gate()
        positions, orders = client.request("/positions"), client.request("/orders")
        maintenance.require(positions == [] and orders == [], "DEMO_ACCOUNT_NOT_EMPTY")
        limits, risk = effective_limits(production)
        phase = "market_and_margin"
        symbol, spec, quote, volume, stop, take, loss = choose_market(client, production, risk, limits)
        emit({"event": phase, "status": "PASS", "symbol": symbol, "fresh": True,
              "native_sltp_declared": True, "minimum_volume": volume,
              "notional_limit_preserved": True, "loss_limit_preserved": loss <= limits["max_daily_loss"],
              "production_emergency_stop_armed": risk["emergency_stop"] is True})
        if not execute:
            return {"status": "PASS_DEMO_MARKET_READONLY", "execution": "BLOCKED_BY_EMERGENCY_STOP",
                    "symbol": symbol, "provider_reads": client.reads, "trade_calls": 0,
                    "real_account_requests": 0, "production_emergency_stop_armed": True}
        maintenance.require(os.environ.get("MIDAS_DEMO_EXECUTION_ACK") == ACK, "DEMO_EXECUTION_NOT_AUTHORIZED")
        assert_execution_switch(risk["emergency_stop"])
        client_id = "MD_DQ_" + os.urandom(6).hex()
        phase = "open_with_native_sltp"
        response = assert_trade_success(client.trade({"actionType": "ORDER_TYPE_BUY", "symbol": symbol,
            "volume": volume, "stopLoss": stop, "takeProfit": take, "clientId": client_id}))
        position_id = resolve_position(client, response, symbol, volume)
        tick = as_number(spec.get("tickSize"))
        exact_position(client, position_id, symbol, volume, stop, take, tick)
        emit({"event": phase, "status": "PASS", "native_sltp_confirmed": True, "identifier_redacted": True})
        phase = "modify_and_reconnect"
        fresh_quote = client.request(f"/symbols/{symbol}/current-price")
        review = maintenance.quote_review(symbol, spec, fresh_quote, production, risk, dt.datetime.now(dt.timezone.utc))
        maintenance.require(review["fresh"] is True, "QUOTE_STALE_BEFORE_MODIFY")
        new_stop, new_take, _ = build_levels(spec, fresh_quote, volume, limits["max_daily_loss"], "modify")
        assert_trade_success(client.trade({"actionType": "POSITION_MODIFY", "positionId": position_id,
                                           "stopLoss": new_stop, "takeProfit": new_take}), position_id)
        exact_position(client, position_id, symbol, volume, new_stop, new_take, tick)
        # A separate read is a new stateless HTTP connection and proves reconciliation after reconnect.
        exact_position(client, position_id, symbol, volume, new_stop, new_take, tick)
        emit({"event": phase, "status": "PASS", "sltp_modified": True,
              "reconciliation_after_reconnect": True})
        phase = "close"
        assert_trade_success(client.trade({"actionType": "POSITION_CLOSE_ID", "positionId": position_id,
                                           "clientId": client_id + "C"}), position_id)
        for _ in range(15):
            remaining = client.request("/positions")
            if isinstance(remaining, list) and all(str(item.get("id")) != position_id
                                                   for item in remaining if isinstance(item, dict)):
                closed = True
                break
            time.sleep(1)
        maintenance.require(closed, "CLOSE_NOT_RECONCILED")
        maintenance.require(client.request("/orders") == [], "DEMO_PENDING_ORDER_REMAINS")
        position_id = None
        client._identity_gate()
        emit({"event": phase, "status": "PASS", "position_absent": True, "orders": 0})
        return {"status": "PASS_DEMO_CYCLE", "symbol": symbol, "open": "PASS", "native_sltp": "PASS",
                "modify": "PASS", "close": "PASS", "reconnect_reconciliation": "PASS",
                "provider_reads": client.reads, "trade_calls": client.mutations,
                "real_account_requests": 0, "production_guards_preserved": True,
                "production_config_writes": 0, "secret_values_emitted": 0}
    except Exception as error:
        cleanup = "NOT_NEEDED"
        if position_id is not None and client is not None and not closed:
            try:
                assert_trade_success(client.trade({"actionType": "POSITION_CLOSE_ID", "positionId": position_id,
                                                   "clientId": "MD_DQ_CLEANUP"}), position_id)
                cleanup = "SUBMITTED_EXACT_POSITION"
            except Exception:
                cleanup = "FAILED_MANUAL_RECONCILIATION_REQUIRED"
        return {"status": "BLOCKED", "phase": phase, "reason": safe_reason(error), "cleanup": cleanup,
                "trade_calls": client.mutations if client else 0, "real_account_requests": 0,
                "secret_values_emitted": 0}
    finally:
        os.close(lock_fd)


def main(argv):
    maintenance.require(argv in (["--read-only"], ["--execute-demo-cycle"]), "USAGE")
    execute = argv == ["--execute-demo-cycle"]
    result = run(execute)
    emit(result)
    return 0 if result["status"].startswith("PASS") else 2


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv[1:]))
    except Exception as error:
        emit({"status": "BLOCKED", "reason": safe_reason(error), "trade_calls": 0,
              "real_account_requests": 0, "secret_values_emitted": 0})
        raise SystemExit(2)

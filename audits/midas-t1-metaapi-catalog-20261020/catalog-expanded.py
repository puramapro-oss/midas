"""Read instruments made addressable by the tested symbol-format correction.

No order endpoint or configuration mutation. The deployment status is reported
separately: passing here does not claim that the new release is installed.
"""
import datetime as dt
import fcntl
import os
import re
import resource
import stat

resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
os.umask(0o077)
runtime = rotation.ROOT / "runtime"
lock = os.open(runtime / ".metaapi-rotation.lock", os.O_RDWR | os.O_NOFOLLOW)
try:
    info = os.fstat(lock)
    rotation.require(stat.S_ISREG(info.st_mode) and info.st_nlink == 1 and info.st_uid == 0
                     and stat.S_IMODE(info.st_mode) == 0o600, "UNSAFE_LOCK")
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
    original = rotation.private_read(runtime / ".env")
    env = rotation.parse_vault(original)
    candidate = rotation.private_read(runtime / "metaapi-token.secret", 4096)
    risk = rotation.protected_runtime(env)
    client = catalog.CatalogReadOnly(env, candidate.decode())
    client.symbols = set(next(r["symbols"] for r in previous_rows if r["event"] == "catalog"))
    pending = sorted({r["symbol"] for r in previous_rows if r["event"] == "static_blocker"})
    account = client.read("account")
    positions, orders = client.read("positions"), client.read("orders")
    rotation.require(isinstance(positions, list) and isinstance(orders, list), "EXPOSURE_SCHEMA")
    catalog.emit({"event": "expanded_plan", "count": len(pending), "positions_count": len(positions), "orders_count": len(orders),
                  "deployment_required": True, "limits_unchanged": True})
    for symbol in pending:
        if client.stopped:
            break
        try:
            spec = catalog.safe_spec(client.read("specification", symbol), symbol)
            catalog.emit({"event": "specification", **spec})
            if spec["profitCurrency"] != "USD":
                catalog.emit({"event": "currency_blocker", "symbol": symbol, "profit_currency": spec["profitCurrency"],
                              "reason": "METAAPI_RISK_CURRENCY_UNSUPPORTED"})
                continue
            quote = client.read("current-price", symbol)
            row = catalog.market_review(spec, quote, env, risk)
            row["deployed_symbol_compatible"] = row["midas_symbol_compatible"]
            row["midas_symbol_compatible"] = re.fullmatch(r"(?=.*[A-Za-z0-9])[A-Za-z0-9#.&+_:-]{1,32}", symbol) is not None
            row["candidate_release_required"] = True
            if row["midas_symbol_compatible"]:
                row["market_blockers"] = [b for b in row["market_blockers"] if b != "midas_symbol_compatible"]
            row["market_sample_pass"] = not row["market_blockers"]
            if row["market_sample_pass"]:
                margins = {}
                for side in ("BUY", "SELL"):
                    value = client.read("margin", symbol, {"symbol": symbol, "type": "ORDER_TYPE_" + side,
                        "volume": spec["minVolume"], "openPrice": quote["ask"]})
                    rotation.require(isinstance(value, dict) and rotation.finite(value.get("margin"), False), "MARGIN_INVALID")
                    margins[side] = {"required_usd": value["margin"], "free_margin_sufficient":
                        rotation.finite(account.get("freeMargin"), False) and account["freeMargin"] > value["margin"]}
                row["margins"] = margins
                row["equity_covers_minimum_without_leverage"] = rotation.finite(account.get("equity")) and \
                    row["min_notional_usd"] <= account["equity"]
                row["external_exposure_flat"] = not positions and not orders
                row["market_and_margin_sample_pass"] = all(v["free_margin_sufficient"] for v in margins.values()) \
                    and row["equity_covers_minimum_without_leverage"] and row["external_exposure_flat"]
            catalog.emit({"event": "market_review", **row})
        except Exception as error:
            catalog.emit({"event": "expanded_error", "symbol": symbol, "reason": catalog.code(error)})
            if str(error) == "CATALOG_CREDIT_BUDGET":
                break
    rotation.require(rotation.private_read(runtime / ".env") == original, "VAULT_CHANGED")
    rotation.require(rotation.private_read(runtime / "metaapi-token.secret", 4096) == candidate, "CANDIDATE_CHANGED")
    rotation.protected_runtime(env)
    catalog.emit({"event": "expanded_summary", "checked_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "provider_calls": client.calls, "estimated_credits": client.credits, "provider_refusal": client.stopped,
        "trade_endpoint_calls": 0, "vault_unchanged": True, "candidate_unchanged": True, "guards_preserved": True})
except Exception as error:
    catalog.emit({"event": "fatal", "status": "BLOCKED", "reason": catalog.code(error), "details_withheld": True})
    raise SystemExit(1) from None
finally:
    os.close(lock)

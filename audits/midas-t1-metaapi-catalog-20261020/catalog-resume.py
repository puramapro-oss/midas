"""Continue only missing/failed catalogue reads; recheck prior passing samples.

`catalog`, `rotation`, and `previous_rows` are injected from reviewed public
evidence, never from copied secrets. No changes to the active environment.
"""
import datetime as dt
import fcntl
import json
import os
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
    specs = {r["symbol"]: r for r in previous_rows if r["event"] == "specification"}
    reviewed = {r["symbol"] for r in previous_rows if r["event"] == "market_review"}
    passing = {r["symbol"] for r in previous_rows if r.get("market_margin_sample_pass") or r.get("market_and_margin_sample_pass")}
    account = client.read("account")
    positions, orders = client.read("positions"), client.read("orders")
    rotation.require(isinstance(positions, list) and isinstance(orders, list), "POSITIONS_ORDERS_SCHEMA")
    catalog.emit({"event": "provider_exposure", "positions_count": len(positions), "orders_count": len(orders),
        "account_type_real": account.get("type") == "ACCOUNT_TRADE_MODE_REAL",
        "fresh_account_read": True})
    for symbol in sorted({r["symbol"] for r in previous_rows if r["event"] == "specification_error"}):
        try:
            specs[symbol] = catalog.safe_spec(client.read("specification", symbol), symbol)
            catalog.emit({"event": "specification", **specs[symbol], "retry": 1})
        except Exception as error:
            catalog.emit({"event": "specification_error", "symbol": symbol, "reason": catalog.code(error), "retry": 1})
            if client.stopped:
                break
    pending = sorted(s for s in specs if specs[s]["profitCurrency"] == "USD" and (s not in reviewed or s in passing))
    pending.sort(key=lambda s: (s not in passing, s))
    catalog.emit({"event": "resume_plan", "pending_count": len(pending), "already_reviewed_not_repeated": len(reviewed - passing)})
    for symbol in pending:
        if client.stopped:
            break
        try:
            quote = client.read("current-price", symbol)
            row = catalog.market_review(specs[symbol], quote, env, risk)
            row["recheck"] = symbol in passing
            if row["market_sample_pass"]:
                margins = {}
                for side in ("BUY", "SELL"):
                    result = client.read("margin", symbol, {"symbol": symbol, "type": "ORDER_TYPE_" + side,
                        "volume": specs[symbol]["minVolume"], "openPrice": quote["ask"]})
                    rotation.require(isinstance(result, dict) and rotation.finite(result.get("margin"), False), "MARGIN_INVALID")
                    margins[side] = {"required_usd": result["margin"],
                        "free_margin_sufficient": rotation.finite(account.get("freeMargin"), False)
                            and account["freeMargin"] > result["margin"]}
                row["margins"] = margins
                row["equity_covers_minimum_without_leverage"] = rotation.finite(account.get("equity")) and \
                    row["min_notional_usd"] <= account["equity"]
                row["external_exposure_flat"] = len(positions) == len(orders) == 0
                row["market_and_margin_sample_pass"] = all(v["free_margin_sufficient"] for v in margins.values()) \
                    and row["equity_covers_minimum_without_leverage"] and row["external_exposure_flat"]
            catalog.emit({"event": "market_review", **row})
        except Exception as error:
            catalog.emit({"event": "quote_or_margin_error", "symbol": symbol, "reason": catalog.code(error)})
            if str(error) == "CATALOG_CREDIT_BUDGET":
                break
    rotation.require(rotation.private_read(runtime / ".env") == original, "VAULT_CHANGED")
    rotation.require(rotation.private_read(runtime / "metaapi-token.secret", 4096) == candidate, "CANDIDATE_CHANGED")
    rotation.protected_runtime(env)
    catalog.emit({"event": "resume_summary", "completed_at": dt.datetime.now(dt.timezone.utc).isoformat(),
        "provider_calls": client.calls, "estimated_credits": client.credits, "provider_refusal": client.stopped,
        "trade_endpoint_calls": 0, "vault_unchanged": True, "candidate_unchanged": True, "guards_preserved": True})
except Exception as error:
    catalog.emit({"event": "fatal", "status": "BLOCKED", "reason": catalog.code(error), "details_withheld": True})
    raise SystemExit(1) from None
finally:
    os.close(lock)

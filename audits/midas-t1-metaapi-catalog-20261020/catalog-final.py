"""Finish two failed specifications, then refresh the passing ETHUSD candidate."""
import datetime as dt
import resource

resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
try:
    env = rotation.parse_vault(rotation.private_read(rotation.ROOT / "runtime/.env"))
    candidate = rotation.private_read(rotation.ROOT / "runtime/metaapi-token.secret", 4096)
    risk = rotation.protected_runtime(env)
    client = catalog.CatalogReadOnly(env, candidate.decode())
    client.symbols = {"AUDSGD+", "CHINA50.v", "ETHUSD"}
    for symbol in ("AUDSGD+", "CHINA50.v"):
        try:
            value = catalog.safe_spec(client.read("specification", symbol), symbol)
            catalog.emit({"event": "specification", **value, "retry": 1})
        except Exception as error:
            catalog.emit({"event": "specification_error", "symbol": symbol, "reason": catalog.code(error), "retry": 1})
    account = client.read("account")
    spec = catalog.safe_spec(client.read("specification", "ETHUSD"), "ETHUSD")
    quote = client.read("current-price", "ETHUSD")
    row = catalog.market_review(spec, quote, env, risk)
    if row["market_sample_pass"]:
        margins = {}
        for side in ("BUY", "SELL"):
            value = client.read("margin", "ETHUSD", {"symbol": "ETHUSD", "type": "ORDER_TYPE_" + side,
                "volume": spec["minVolume"], "openPrice": quote["ask"]})
            rotation.require(isinstance(value, dict) and rotation.finite(value.get("margin"), False), "MARGIN_INVALID")
            margins[side] = {"required_usd": value["margin"], "free_margin_sufficient":
                rotation.finite(account.get("freeMargin"), False) and account["freeMargin"] > value["margin"]}
        row["margins"] = margins
        row["equity_covers_minimum_without_leverage"] = rotation.finite(account.get("equity")) and \
            row["min_notional_usd"] <= account["equity"]
        row["market_and_margin_sample_pass"] = all(v["free_margin_sufficient"] for v in margins.values()) \
            and row["equity_covers_minimum_without_leverage"]
    catalog.emit({"event": "final_candidate", **row, "specification": spec,
                  "trade_endpoint_calls": 0, "financial_activation": "BLOCKED"})
except Exception as error:
    catalog.emit({"event": "fatal", "status": "BLOCKED", "reason": catalog.code(error), "details_withheld": True})
    raise SystemExit(1) from None

"""Independent arithmetic oracle. Stdlib only; no product import or product output.

Decimal prices and Fraction accounting make the expected amounts independent of
the JS calculation under test. This file only writes inside its own audit folder.
"""
from datetime import datetime, timezone
from decimal import Decimal, localcontext
from fractions import Fraction as F
from pathlib import Path
import json
import math

ROOT = Path(__file__).resolve().parent
SUBJECT = "c6d17641ab3a8680028c93d9e83613cfe9a3ca65"
STEP = 4 * 3600000


def stamp(text):
    return int(datetime.fromisoformat(text.replace("Z", "+00:00")).timestamp() * 1000)


def iso(ms):
    return datetime.fromtimestamp(ms / 1000, timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def decimal(value):
    with localcontext() as ctx:
        ctx.prec = 45
        return str(Decimal(value.numerator) / Decimal(value.denominator))


def write(name, data):
    (ROOT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n")


def display_number(value, signed=False):
    whole, fractional = f"{float(value):.8f}".split(".")
    return ("+" if signed and value > 0 else "") + whole + "," + fractional.rstrip("0").ljust(2, "0")


def prepare():
    first = stamp("2026-09-02T00:00:00Z")
    end = stamp("2026-10-02T00:00:00Z")
    as_of = end + STEP
    candles = []
    for i in range(180):
        if i <= 50:
            o, h, l, c = 100, 101, 99, 100 if i % 2 == 0 else 99.8
        elif i == 51:
            o, h, l, c = 102, 103, 101.8, 102.5
        elif i == 178:
            o, h, l, c = 102.5, 104.5, 102, 104
        elif i == 179:
            o, h, l, c = 104, 108, 103.8, 107
        else:
            o, h, l, c = 102.5, 103, 102, 102.5
        candles.append(dict(timestamp=first + i * STEP, open=o, high=h, low=l, close=c, volume=1000))
    raw = [[c["timestamp"], *[str(c[k]) for k in ["open", "high", "low", "close", "volume"]],
            c["timestamp"] + STEP - 1, "0", 1, "0", "0", "0"] for c in candles]
    request = dict(pair="BTC/USDT", strategy="dca", timeframe="4h", capital=10000,
                   startDate=iso(first), endDate=iso(end), stopLossPct=3, takeProfitPct=5)
    # Closed candle 50: RSI=50, ATR=2, DCA first purchase is due; confidence=.6.
    # The signal's indicative 100 is NOT the executable opening price (102).
    capital, fee, slip = F(10000), F(1, 1000), F(1, 2000)
    entry = F(102) * (1 + slip)
    stop, target = entry * F(97, 100), entry * F(105, 100)
    notional = capital * F(2, 100) / F(3, 100)
    quantity = notional / entry
    assert notional * (1 + fee) < capital  # risk sizing wins over capital cap
    exit_price = target * (1 - slip)
    gross = quantity * (exit_price - entry)
    entry_fee, exit_fee = notional * fee, quantity * exit_price * fee
    fees = entry_fee + exit_fee
    net = gross - fees
    final = capital + net
    values = {"entry_price": entry, "stop_loss": stop, "target_before_exit_slippage": target,
              "exit_price": exit_price, "quantity": quantity, "quote_amount": notional,
              "gross_pnl": gross, "entry_fee": entry_fee, "exit_fee": exit_fee,
              "fees": fees, "net_pnl": net, "pnl_pct_notional": net / notional * 100,
              "pnl_pct_capital": net / capital * 100, "final_equity": final}
    # 181 observations: first opening, then 180 closes. Final liquidation includes
    # exit slippage + exit fee, so raw last-close mark must be replaced.
    eq = [capital] + [capital] * 51
    eq += [capital - entry_fee + (F(str(c["close"])) - entry) * quantity for c in candles[51:179]]
    eq += [final]
    assert len(eq) == 181 and all(a <= b for a, b in zip(eq, eq[1:]))
    returns = [b / a - 1 for a, b in zip(eq, eq[1:])]
    mean = sum(returns) / len(returns)
    sample_variance = sum((r - mean) ** 2 for r in returns) / (len(returns) - 1)
    sharpe = float(mean) / math.sqrt(float(sample_variance)) * math.sqrt(365 * 6)
    annualized = math.expm1(math.log(float(final / capital)) * 365 / 30) * 100
    trade = dict(entry_date=iso(first + 51 * STEP), exit_date=iso(end), side="buy",
                 entry_price=float(entry), exit_price=float(exit_price), quantity=float(quantity),
                 pnl=float(net), pnl_pct=float(net / notional * 100), fees=float(fees),
                 signal_confidence=.6, exit_reason="take_profit")
    row = dict(id="00000000-0000-4000-8000-000000000044", user_id="00000000-0000-4000-8000-000000000004",
               is_paper_trade=True, pair="BTC/USDT", side="buy", strategy="dca", status="closed",
               quantity=float(quantity), quote_amount=float(notional), entry_price=float(entry),
               exit_price=float(exit_price), stop_loss=float(stop), take_profit=float(target),
               pnl=float(net), pnl_basis="net", fees=float(fees), exchange="synthetic-audit",
               created_at=trade["entry_date"], updated_at=trade["exit_date"], closed_at=trade["exit_date"])
    gross_row = {**row, "pnl": float(gross), "pnl_basis": "gross"}
    warnings = ["annualization_assumes_uncorrelated_returns", "simulated_fees_and_slippage",
                "stop_before_target_if_intrabar_order_unknown", "trailing_extremes_apply_next_bar",
                "final_position_forced_closed", "historical_simulation_not_future_guarantee",
                "sortino_undefined", "profit_factor_undefined"]
    summary = dict(total_trades=1, winning_trades=1, losing_trades=0, breakeven_trades=0, win_rate=100,
                   total_pnl=float(net), total_pnl_pct=float(net / capital * 100), total_fees=float(fees),
                   max_drawdown=0, max_drawdown_pct=0, profit_factor=None, sortino_ratio=None,
                   calmar_ratio=None, recovery_factor=None, avg_win=float(net), avg_loss=0,
                   best_trade=float(net), worst_trade=float(net), max_consecutive_wins=1,
                   max_consecutive_losses=0, avg_holding_time_hours=516, sharpe_ratio=sharpe,
                   annualized_return_pct=annualized, metric_warnings=warnings)
    fixture = dict(subject_sha=SUBJECT, provenance="synthetic audit fixture; not exchange observations",
                   browser_clock=iso(end), report_as_of=iso(as_of), report_as_of_ms=as_of,
                   request=request, candles=candles, binance_klines=raw,
                   weekly_period=dict(period_start=iso(as_of - 7 * 86400000), period_end=iso(as_of)),
                   paper_net=[row], paper_gross=[gross_row])
    expected = dict(subject_sha=SUBJECT, arithmetic="exact fractions; decimal strings rounded at 45 significant digits",
                    decimals={k: decimal(v) for k, v in values.items()}, numbers={k: float(v) for k, v in values.items()},
                    first_signal=dict(action="buy", confidence=.6, entry_price=100, stop_loss=94, take_profit=108),
                    trade=trade, summary=summary,
                    equity_curve=[dict(timestamp=first + i * STEP, value=float(v)) for i, v in enumerate(eq)],
                    monthly_returns=[dict(month="2026-10", pnl=float(net), pnl_pct=float(net / capital * 100), trades=1, win_rate=100)],
                    display=dict(net=display_number(net, True) + " USDT", percentage=display_number(net / capital * 100, True) + " %",
                                 fees=display_number(fees) + " USDT", sharpe=display_number(sharpe),
                                 profit_factor="Indéfini", win_rate="100,00 %", holding="516h 0m"),
                    pdf_tokens=["Positions clôturées : 1", "P&L brut : 329.83 USDT", "Frais enregistrés : 13.66 USDT",
                                "P&L net : 316.17 USDT", "Profit factor : Indéfini (aucune perte)", "BTC/USDT | 1 positions | Net : 316.17 USDT",
                                "2026-10-02T04:00:00.000Z", "sans conversion EUR ou USD", "aucun rendement futur",
                                "validation scientifique globale", "\\u{1f9ea}", "MARQUEUR-FINAL-NOM-T4"])
    # Forced close variant: same 180 candles except final high<target and close=106.
    timeout_exit = F(106) * (1 - slip)
    timeout_gross = (timeout_exit - entry) * quantity
    timeout_fees = entry_fee + timeout_exit * quantity * fee
    expected["timeout"] = dict(exit_price=float(timeout_exit), gross_pnl=float(timeout_gross), fees=float(timeout_fees),
                               net_pnl=float(timeout_gross - timeout_fees), final_equity=float(capital + timeout_gross - timeout_fees))
    write("fixture.json", fixture)
    write("expected.json", expected)
    print(json.dumps({"subject_sha": SUBJECT, "candles": len(candles), "oracle": expected["decimals"]}, indent=2))


if __name__ == "__main__":
    prepare()

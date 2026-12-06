import datetime
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('demo_search', Path(__file__).with_name('demo-instrument-search.py'))
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class SearchTests(unittest.TestCase):
    def run_search(self, *, blocked=(), error=None, identity=True, stale_after=False, margin=1):
        calls = []
        now = datetime.datetime(2026, 10, 26, tzinfo=datetime.timezone.utc)

        def call(path, body):
            calls.append((path, body))
            if error and len(calls) == 4:
                raise ValueError(error)
            if path == '/account-information':
                return {'currency': 'USD', 'freeMargin': 10}
            if path in ('/positions', '/orders'):
                return []
            if path.endswith('/specification'):
                return {'minVolume': 0.01, 'maxVolume': 100}
            if path.endswith('/current-price'):
                return {'ask': 1}
            if path == '/calculate-margin':
                return {'margin': margin}
            raise AssertionError('ENDPOINT_NOT_ALLOWED')

        def review(symbol, _spec, _quote, _now):
            row = {key: True for key in ['fresh', 'notional_within_limit', 'spread_within_limit',
                   'estimated_slippage_within_limit', 'market_orders_declared_supported',
                   'full_trading_mode_declared', 'sl_tp_declared_supported']}
            row.update(symbol=symbol, minimum_stop_distance=0, quote_age_ms=1)
            for key in blocked:
                row[key] = False
            if stale_after and any(path == '/calculate-margin' for path, _ in calls):
                row['fresh'] = False
            return row

        return module.search(call, review, lambda _: identity, lambda: now), calls

    def test_admissible_uses_minimum_volume_and_never_trades(self):
        result, calls = self.run_search()
        self.assertEqual(result['status'], 'PASS_READ_ONLY_CANDIDATE')
        self.assertEqual(result['selected_symbol'], 'LTCUSD')
        self.assertEqual(result['provider_attempts'], 6)
        self.assertEqual(calls[-1][1]['volume'], 0.01)
        self.assertFalse(result['execution_authorized'])
        self.assertFalse(result['broker_sl_tp_verified'])
        self.assertFalse(any('/trade' in path for path, _ in calls))

    def test_risk_and_freshness_fail_before_margin(self):
        for key in ['fresh', 'notional_within_limit', 'spread_within_limit',
                    'estimated_slippage_within_limit', 'sl_tp_declared_supported']:
            with self.subTest(key=key):
                result, calls = self.run_search(blocked=[key])
                self.assertEqual(result['status'], 'BLOCKED_NO_ADMISSIBLE_INSTRUMENT')
                self.assertEqual(len(calls), 11)
                self.assertFalse(any(path == '/calculate-margin' for path, _ in calls))

    def test_foreign_or_real_identity_stops_before_any_market_access(self):
        result, calls = self.run_search(identity=False)
        self.assertEqual(result['reason'], 'DEMO_IDENTITY_OR_PERMISSION')
        self.assertEqual(len(calls), 1)

    def test_rate_limit_stops_without_any_retry(self):
        result, calls = self.run_search(error='METAAPI_HTTP_429')
        self.assertEqual(result['reason'], 'METAAPI_HTTP_429')
        self.assertEqual(len(calls), 4)
        self.assertEqual(result['retries'], 0)

    def test_missing_instrument_continues_without_retrying_it(self):
        result, calls = self.run_search(error='METAAPI_HTTP_404')
        self.assertEqual(result['status'], 'PASS_READ_ONLY_CANDIDATE')
        self.assertEqual(result['selected_symbol'], 'ADAUSD')
        self.assertEqual(result['instruments'][0], {'symbol': 'LTCUSD', 'status': 'UNAVAILABLE_404'})
        self.assertEqual(sum(path == '/symbols/LTCUSD/specification' for path, _ in calls), 1)
        self.assertEqual(result['retries'], 0)

    def test_unexpected_error_never_echoes_private_provider_text(self):
        result, calls = self.run_search(error='private provider body not safe for a receipt')
        self.assertEqual(result['reason'], 'READ_ONLY_SEARCH_FAILED')
        self.assertNotIn('private', str(result))
        self.assertEqual(len(calls), 4)

    def test_expired_quote_after_margin_is_not_pass(self):
        result, _ = self.run_search(stale_after=True)
        self.assertNotEqual(result['status'], 'PASS_READ_ONLY_CANDIDATE')

    def test_nonfinite_or_malformed_margin_is_not_pass(self):
        for margin in [None, True, '1', float('nan'), float('inf'), -1]:
            with self.subTest(margin=margin):
                result, _ = self.run_search(margin=margin)
                self.assertEqual(result['reason'], 'MARGIN_RESPONSE')


if __name__ == '__main__':
    unittest.main()

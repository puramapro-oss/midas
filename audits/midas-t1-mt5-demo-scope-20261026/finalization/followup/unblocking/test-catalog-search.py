import datetime
import importlib.util
from pathlib import Path
import unittest

base = Path(__file__).parent
spec = importlib.util.spec_from_file_location('catalog_search', base / 'catalog-search.py')
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)
previous = (base.parent / 'demo-instrument-search.py').read_text().split('\ndef main():')[0]


class CatalogTests(unittest.TestCase):
    def run_search(self, catalog=None, error=None, identity=True, linear=True, blocked=False):
        calls=[]
        def call(path, body):
            calls.append((path,body))
            if error and path.endswith('/specification'):
                raise ValueError(error)
            if path=='/account-information':
                return dict(currency='USD',freeMargin=100)
            if path in ('/positions','/orders'):
                return []
            if path=='/symbols':
                return catalog if catalog is not None else ['LTCUSD','EURUSD','DOGEUSD','EOSUSD','TRXUSD','ALGOUSD','FAKEEUR']
            if path.endswith('/specification'):
                return dict(minVolume=.01,maxVolume=100,priceCalculationMode='SYMBOL_CALC_MODE_CFD' if linear else 'SYMBOL_CALC_MODE_FUTURES')
            if path.endswith('/current-price'):
                return dict(ask=1)
            if path=='/calculate-margin':
                return dict(margin=1)
            raise AssertionError('UNEXPECTED_ENDPOINT')
        def review(symbol,*_args):
            row={key:True for key in ['fresh','notional_within_limit','spread_within_limit','estimated_slippage_within_limit',
                                     'market_orders_declared_supported','full_trading_mode_declared','sl_tp_declared_supported']}
            row.update(symbol=symbol,minimum_stop_distance=0,quote_age_ms=1)
            if blocked:
                row['spread_within_limit']=False
            return row
        result=module.catalog_search(call,review,lambda _:identity,lambda:datetime.datetime.now(datetime.timezone.utc),previous)
        return result,calls

    def test_identity_before_catalogue_and_no_old_symbol_or_order_call(self):
        result,calls=self.run_search()
        self.assertEqual(result['status'],'PASS_READ_ONLY_CANDIDATE')
        self.assertEqual(result['selected_symbol'],'DOGEUSD')
        self.assertEqual([path for path,_ in calls[:4]],['/account-information','/positions','/orders','/symbols'])
        self.assertEqual(result['provider_attempts'],7)
        self.assertFalse(any('/trade' in p or any(s in p for s in module.PREVIOUS) for p,_ in calls))

    def test_four_sample_maximum_and_exact_request_count(self):
        result,calls=self.run_search(blocked=True)
        self.assertEqual(result['status'],'BLOCKED_NO_ADMISSIBLE_INSTRUMENT')
        self.assertEqual(len(result['sampled_symbols']),4)
        self.assertEqual(len(calls),12)
        self.assertEqual(result['provider_attempts'],12)

    def test_invalid_catalog_never_reaches_market(self):
        for catalog in [[],['../trade'],['AUSD']*10001,{},[3]]:
            result,calls=self.run_search(catalog=catalog)
            self.assertEqual(result['reason'],'CATALOG_INVALID');self.assertEqual(len(calls),4)

    def test_no_new_candidate_is_not_exhaustive_success(self):
        result,_=self.run_search(catalog=['EURUSD','LTCUSD'])
        self.assertEqual(result['reason'],'NO_NEW_CATALOG_CANDIDATE')

    def test_invalid_catalog_diagnostic_exposes_only_type_and_counts(self):
        result,calls=self.run_search(catalog=['../private-symbol'])
        self.assertEqual(result['catalog_diagnostic'],dict(type='list',count=1,invalid_literal_count=1))
        self.assertNotIn('private-symbol',str(result));self.assertEqual(len(calls),4)

    def test_foreign_identity_stops_before_catalog(self):
        result,calls=self.run_search(identity=False)
        self.assertEqual(result['reason'],'DEMO_IDENTITY_OR_PERMISSION');self.assertEqual(len(calls),1)

    def test_429_stops_without_retry(self):
        result,calls=self.run_search(error='METAAPI_HTTP_429')
        self.assertEqual(result['reason'],'METAAPI_HTTP_429');self.assertEqual(len(calls),5)
        self.assertEqual(result['retries'],0)

    def test_nonlinear_valuation_never_calculates_margin(self):
        result,calls=self.run_search(linear=False)
        self.assertEqual(result['status'],'BLOCKED_NO_ADMISSIBLE_INSTRUMENT')
        self.assertFalse(any(path=='/calculate-margin' for path,_ in calls))


if __name__=='__main__':
    unittest.main()

import { describe, expect, it } from 'vitest';
import {
  assertMinimumAccountMargin,
  configuredAccountMoney,
  contractedAccountMoney,
  unknownProviderMoney,
} from './provider-money';

describe('typed provider-money contract', () => {
  const minimum = configuredAccountMoney(10, 'EUR');

  it.each([
    {
      freeMargin: unknownProviderMoney(100, 'accountInformation.freeMargin'),
      requiredMargin: contractedAccountMoney(20, 'EUR'),
    },
    {
      freeMargin: contractedAccountMoney(100, 'EUR'),
      requiredMargin: unknownProviderMoney(20, 'calculateMargin.margin'),
    },
  ])('rejects every unknown provider unit before arithmetic', values => {
    expect(() => assertMinimumAccountMargin({ ...values, minimumRemaining: minimum, accountCurrency: 'EUR' }))
      .toThrow('DEMO_MARGIN_UNIT_UNPROVEN');
  });

  it('rejects mismatched account currencies', () => {
    expect(() => assertMinimumAccountMargin({
      freeMargin: contractedAccountMoney(100, 'EUR'),
      requiredMargin: contractedAccountMoney(20, 'USD'),
      minimumRemaining: minimum,
      accountCurrency: 'EUR',
    })).toThrow('DEMO_MARGIN_CURRENCY_MISMATCH');
  });

  it('uses exact decimal alignment at and above the reserve boundary', () => {
    expect(() => assertMinimumAccountMargin({
      freeMargin: contractedAccountMoney(0.3, 'EUR'),
      requiredMargin: contractedAccountMoney(0.2, 'EUR'),
      minimumRemaining: configuredAccountMoney(0.1, 'EUR'),
      accountCurrency: 'EUR',
    })).toThrow('DEMO_MARGIN_INSUFFICIENT');

    expect(() => assertMinimumAccountMargin({
      freeMargin: contractedAccountMoney(0.3, 'EUR'),
      requiredMargin: contractedAccountMoney(0.2, 'EUR'),
      minimumRemaining: configuredAccountMoney(0.09999999999999999, 'EUR'),
      accountCurrency: 'EUR',
    })).not.toThrow();
  });

  it.each([NaN, Infinity, -1])('rejects invalid monetary amount %s', amount => {
    expect(() => unknownProviderMoney(amount, 'calculateMargin.margin')).toThrow('DEMO_MARGIN_AMOUNT_INVALID');
  });
});

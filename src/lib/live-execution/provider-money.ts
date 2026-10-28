export type ProviderMoneySource = 'accountInformation.freeMargin' | 'calculateMargin.margin';

export type ProviderMoney =
  | { amount: number; unit: 'unknown'; source: ProviderMoneySource }
  | { amount: number; unit: 'account-currency'; currency: string; evidence: 'provider-contract' };

export type ConfiguredMoney = {
  amount: number;
  unit: 'account-currency';
  currency: string;
  evidence: 'configuration';
};

type Decimal = { atoms: bigint; scale: number };

function decimal(value: number): Decimal {
  if (!Number.isFinite(value) || value < 0) throw new Error('DEMO_MARGIN_AMOUNT_INVALID');
  const match = /^(\d+)(?:\.(\d+))?(?:e([+-]?\d+))?$/i.exec(String(value));
  if (!match) throw new Error('DEMO_MARGIN_AMOUNT_INVALID');
  const fraction = match[2] ?? '';
  const exponent = Number(match[3] ?? 0);
  let atoms = BigInt(`${match[1]}${fraction}`);
  let scale = fraction.length - exponent;
  if (scale < 0) {
    atoms *= BigInt(10) ** BigInt(-scale);
    scale = 0;
  }
  return { atoms, scale };
}

function align(values: readonly Decimal[]): bigint[] {
  const scale = Math.max(...values.map(value => value.scale));
  return values.map(value => value.atoms * BigInt(10) ** BigInt(scale - value.scale));
}

export function unknownProviderMoney(amount: number, source: ProviderMoneySource): ProviderMoney {
  decimal(amount);
  return { amount, unit: 'unknown', source };
}

export function contractedAccountMoney(amount: number, currency: string): ProviderMoney {
  decimal(amount);
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('DEMO_MARGIN_CURRENCY_INVALID');
  return { amount, unit: 'account-currency', currency, evidence: 'provider-contract' };
}

export function configuredAccountMoney(amount: number, currency: string): ConfiguredMoney {
  decimal(amount);
  if (!/^[A-Z]{3}$/.test(currency)) throw new Error('DEMO_MARGIN_CURRENCY_INVALID');
  return { amount, unit: 'account-currency', currency, evidence: 'configuration' };
}

/** No provider amount may participate in arithmetic until its unit is backed by
 * an explicit provider contract. Decimal alignment avoids binary float drift at
 * the configured reserve boundary. */
export function assertMinimumAccountMargin(input: {
  freeMargin: ProviderMoney;
  requiredMargin: ProviderMoney;
  minimumRemaining: ConfiguredMoney;
  accountCurrency: string;
}): void {
  const { freeMargin, requiredMargin, minimumRemaining, accountCurrency } = input;
  if (freeMargin.unit === 'unknown' || requiredMargin.unit === 'unknown') {
    throw new Error('DEMO_MARGIN_UNIT_UNPROVEN');
  }
  if (freeMargin.currency !== accountCurrency || requiredMargin.currency !== accountCurrency ||
      minimumRemaining.currency !== accountCurrency) {
    throw new Error('DEMO_MARGIN_CURRENCY_MISMATCH');
  }
  const [free, required, minimum] = align([
    decimal(freeMargin.amount), decimal(requiredMargin.amount), decimal(minimumRemaining.amount),
  ]);
  if (free - required <= minimum) throw new Error('DEMO_MARGIN_INSUFFICIENT');
}

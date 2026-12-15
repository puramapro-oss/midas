import { expect, test } from '@playwright/test';

test('identifie un titre par ISIN et respecte le filtre de marché', async ({ page }) => {
  const response = await page.goto('/');
  expect(response?.ok()).toBe(true);
  // Inspect the server-rendered controls independently of hydration speed.
  const initialControls = await page.evaluate(html => {
    const document = new DOMParser().parseFromString(html, 'text/html');
    return [...document.querySelectorAll('#marches input[type="search"], #marches select')]
      .map(control => control.matches(':disabled'));
  }, await response!.text());
  expect(initialControls).toEqual([true, true]);
  const search = page.getByRole('searchbox');
  await search.fill('nl 0000235190');
  await expect(page.getByText('1 fiche disponible', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Actions AIR Airbus' }).click();
  const sheet = page.locator('#fiche-instrument');
  await expect(sheet).toContainText('ISIN NL0000235190');
  await expect(search).toHaveValue('nl 0000235190');
  await expect(sheet.getByRole('link', { name: /Euronext Paris/ })).toHaveAttribute(
    'href', 'https://live.euronext.com/en/product/equities/NL0000235190-XPAR'
  );
  await page.getByRole('combobox', { name: 'Marché' }).selectOption('Forex');
  await expect(page.getByText(/Aucun résultat/)).toBeVisible();
  await expect(sheet.getByRole('heading')).toHaveCount(0);
  await search.fill('###');
  await expect(page.getByText(/Aucun résultat/)).toBeVisible();
  await search.fill('');
  await expect(page.getByRole('link', { name: /Forex EUR\/USD/ })).toBeVisible();
});

test('distingue titres, fonds, spot, dérivés, non coté et financement participatif', async ({ page }) => {
  await page.goto('/');
  const market = page.getByRole('combobox', { name: 'Marché' });
  const sheet = page.locator('#fiche-instrument');
  const cases = [
    { family: 'Actions', name: 'Actions AIR Airbus', text: 'titre Airbus', comparison: true },
    { family: 'ETF', name: /^ETF CW8 /, text: 'Part de fonds cotée en bourse', comparison: true },
    { family: 'Obligations', name: /^Obligations OAT /, text: 'coupon couru', comparison: false },
    { family: 'Fonds', name: /^Fonds OPC /, text: 'portefeuille collectif', comparison: false },
    { family: 'Cryptos', name: 'Cryptos BTC/EUR Bitcoin', text: 'Crypto au comptant (spot)', comparison: true },
    { family: 'Dérivés', name: /^Dérivés CFD /, text: 'sans détention du sous-jacent', comparison: false },
    { family: 'Non coté', name: /^Non coté NON COTÉ /, text: 'participation au capital', comparison: false },
    { family: 'Participatif', name: /^Participatif CROWDFUNDING /, text: 'prêt ou par une souscription', comparison: false },
  ];

  for (const { family, name, text, comparison } of cases) {
    await market.selectOption(family);
    await page.getByRole('link', { name }).click();
    await expect(sheet).toContainText(text);
    await expect(sheet.getByRole('link', { name: /Comparer les offres/ })).toHaveCount(comparison ? 1 : 0);
    await expect(page.locator('#comparer-les-couts')).toHaveCount(comparison ? 1 : 0);
    await expect(sheet.getByRole('button')).toHaveCount(1);
    await expect(sheet.getByRole('button')).toHaveText('Définir comme favori sur cet appareil');
  }
});

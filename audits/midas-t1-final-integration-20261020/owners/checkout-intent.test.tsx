import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ push: vi.fn(), network: vi.fn(), uuid: vi.fn(), userId: 'fixture-user' as string | null, authLoading: false }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({
  user: mocks.userId ? { id: mocks.userId } : null, loading: mocks.authLoading,
  isAuthenticated: !!mocks.userId, isSuperAdmin: false, plan: 'free',
}) }));
vi.mock('framer-motion', () => ({ motion: { p: 'p' }, useInView: () => true }));
vi.mock('@/components/landing/pricing-header', () => ({ PricingHeader: () => <div /> }));
vi.mock('@/components/landing/pricing-card', () => ({ PricingCard: ({ plan, cta }: {
  plan: { slug: string }; cta: { label: string; disabled?: boolean; onClick?: () => void };
}) => <button data-plan={plan.slug} onClick={cta.onClick} disabled={cta.disabled}>{cta.label}</button> }));
vi.mock('@/lib/stripe/plans', () => ({ PLANS: {
  pro: { name: 'Pro', price: { monthly: 39, yearly: 390 } },
  ultra: { name: 'Ultra', price: { monthly: 79, yearly: 790 } },
} }));
import SubscribeClient from '@/app/subscribe/SubscribeClient';
import UpgradePrompt from '@/components/shared/UpgradePrompt';
import Pricing from '@/components/landing/Pricing';
let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.userId = 'fixture-user'; mocks.authLoading = false;
  mocks.network.mockRejectedValue(new Error('synthetic network failure'));
  let counter = 0;
  mocks.uuid.mockImplementation(() => `00000000-0000-4000-8000-${String(++counter).padStart(12, '0')}`);
  vi.stubGlobal('fetch', mocks.network);
  vi.stubGlobal('crypto', { randomUUID: mocks.uuid });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div'); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });
const click = () => act(async () => container.querySelector('button')?.click());
for (const next of [{ plan: 'ultra', period: 'monthly' }, { plan: 'pro', period: 'yearly' }] as const) {
  it(`uses a new intent UUID when the mounted subscription changes to ${next.plan}/${next.period}`, async () => {
    await act(async () => root.render(<SubscribeClient plan="pro" period="monthly" />));
    await click();
    await act(async () => root.render(<SubscribeClient plan={next.plan} period={next.period} />));
    await click();
    expect(mocks.network).toHaveBeenCalledTimes(2);
    const first = JSON.parse(mocks.network.mock.calls[0][1].body);
    const second = JSON.parse(mocks.network.mock.calls[1][1].body);
    expect(second).toMatchObject(next);
    expect(second.idempotencyKey).not.toBe(first.idempotencyKey);
  });
}

it('keeps the same UUID for a retry with unchanged subscription intent', async () => {
  await act(async () => root.render(<SubscribeClient plan="pro" period="monthly" />));
  await click(); await click();
  expect(JSON.parse(mocks.network.mock.calls[1][1].body).idempotencyKey)
    .toBe(JSON.parse(mocks.network.mock.calls[0][1].body).idempotencyKey);
});
it('renews the UUID when the mounted subscription changes authenticated account', async () => {
  await act(async () => root.render(<SubscribeClient plan="pro" period="monthly" />)); await click();
  mocks.userId = 'fixture-other';
  await act(async () => root.render(<SubscribeClient plan="pro" period="monthly" />)); await click();
  expect(JSON.parse(mocks.network.mock.calls[1][1].body).idempotencyKey)
    .not.toBe(JSON.parse(mocks.network.mock.calls[0][1].body).idempotencyKey);
});
it('does not create an intention while subscription identity is loading', async () => {
  mocks.authLoading = true;
  await act(async () => root.render(<SubscribeClient plan="pro" period="monthly" />)); await click();
  expect(container.querySelector('button')?.disabled).toBe(true);
  expect(mocks.network).not.toHaveBeenCalled(); expect(mocks.uuid).not.toHaveBeenCalled();
});
it('redirects anonymous subscription before creating an intention', async () => {
  mocks.userId = null;
  await act(async () => root.render(<SubscribeClient plan="pro" period="monthly" />)); await click();
  expect(mocks.push).toHaveBeenCalledWith('/login?next=/subscribe?plan=pro&period=monthly');
  expect(mocks.network).not.toHaveBeenCalled(); expect(mocks.uuid).not.toHaveBeenCalled();
});
it('renews UpgradePrompt intention when plan or authenticated account changes and preserves retries', async () => {
  await act(async () => root.render(<UpgradePrompt requiredPlan="pro" />)); await click(); await click();
  await act(async () => root.render(<UpgradePrompt requiredPlan="ultra" />)); await click();
  mocks.userId = 'fixture-other';
  await act(async () => root.render(<UpgradePrompt requiredPlan="ultra" />)); await click();
  const keys = mocks.network.mock.calls.map((call) => JSON.parse(call[1].body).idempotencyKey);
  expect(keys[0]).toBe(keys[1]); expect(keys[2]).not.toBe(keys[1]); expect(keys[3]).not.toBe(keys[2]);
});
it('renews Pricing intention when the authenticated account changes', async () => {
  await act(async () => root.render(<Pricing />));
  await act(async () => (container.querySelector('[data-plan="pro"]') as HTMLButtonElement).click());
  mocks.userId = 'fixture-other';
  await act(async () => root.render(<Pricing />));
  await act(async () => (container.querySelector('[data-plan="pro"]') as HTMLButtonElement).click());
  expect(JSON.parse(mocks.network.mock.calls[1][1].body).idempotencyKey)
    .not.toBe(JSON.parse(mocks.network.mock.calls[0][1].body).idempotencyKey);
});

import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ push: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: mocks.push }) }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'fixture-user' }, loading: false }) }));
vi.mock('@/lib/stripe/plans', () => ({
  PLANS: {
    pro: { name: 'Pro', price: { monthly: 39, yearly: 390 } },
    ultra: { name: 'Ultra', price: { monthly: 79, yearly: 790 } },
  },
}));

import SubscribeClient from './SubscribeClient';
import SubscribePage from './page';

let container: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

beforeEach(async () => {
  vi.clearAllMocks();
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('crypto', { randomUUID: vi.fn(() => '0fca7502-bb33-4a30-a29f-c75148dbad1b') });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => root.render(<SubscribeClient plan="pro" period="monthly" />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function clickStart() {
  const button = container.querySelector('button');
  expect(button).not.toBeNull();
  await act(async () => button?.click());
  return button as HTMLButtonElement;
}

describe('SubscribeClient checkout recovery', () => {
  it('recovers from an incomplete successful response and announces the error', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }));

    const button = await clickStart();

    expect(button.disabled).toBe(false);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Réponse de paiement incomplète');
  });

  it('keeps the same client attempt key for a safe retry after a network failure', async () => {
    vi.mocked(fetch)
      .mockRejectedValueOnce(new Error('network unavailable'))
      .mockRejectedValueOnce(new Error('network unavailable'));

    await clickStart();
    await clickStart();

    expect(fetch).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(vi.mocked(fetch).mock.calls[0]?.[1]?.body));
    const secondBody = JSON.parse(String(vi.mocked(fetch).mock.calls[1]?.[1]?.body));
    expect(firstBody.idempotencyKey).toBe('0fca7502-bb33-4a30-a29f-c75148dbad1b');
    expect(secondBody.idempotencyKey).toBe(firstBody.idempotencyKey);
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });

  it('redirects an unauthenticated checkout request to login without leaving the button disabled', async () => {
    vi.mocked(fetch).mockResolvedValue(new Response(JSON.stringify({ error: 'Connexion requise' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    }));

    const button = await clickStart();

    expect(mocks.push).toHaveBeenCalledWith('/login?next=/subscribe?plan=pro&period=monthly');
    expect(button.disabled).toBe(false);
  });
});

describe('SubscribePage query validation', () => {
  it('falls back to the safe plan and period for untrusted query values', async () => {
    const page = await SubscribePage({
      searchParams: Promise.resolve({ plan: 'owner-secret', period: 'forever' }),
    });

    expect(page.props).toMatchObject({ plan: 'pro', period: 'monthly' });
  });

  it('accepts only the supported alternate values', async () => {
    const page = await SubscribePage({
      searchParams: Promise.resolve({ plan: 'ultra', period: 'yearly' }),
    });

    expect(page.props).toMatchObject({ plan: 'ultra', period: 'yearly' });
  });
});

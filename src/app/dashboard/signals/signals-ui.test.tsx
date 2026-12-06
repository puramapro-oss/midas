import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SignalsPage from './page'
import { parseSignalsPayload } from './signal-contract'

let root: Root
let container: HTMLDivElement
const network = vi.fn()
const reply = (body: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body })
const signal = (overrides: Record<string, unknown> = {}) => ({
  id: 'signal-1', pair: 'BTC/USDT', exchange: 'source-test', direction: 'buy', strength: 'strong',
  composite_score: '0.71', confidence: 0.72, entry_price: '65000.5', stop_loss: '63000',
  take_profit: '69000', risk_reward_ratio: '2', timeframe: '1h', strategy_recommended: 'Confluence',
  reasoning: 'Tendance et volume concordants.', is_active: true,
  created_at: '2026-10-20T10:00:00.000Z', expires_at: '2026-10-20T14:00:00.000Z',
  indicators: { agents: [
    { agent_name: 'technical', signal: 'bullish', confidence: 0.8, reasoning: 'Structure haussière.' },
    { agent_name: 'memory', signal: 'bullish', confidence: 1, reasoning: 'privé' },
  ] },
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('fetch', network)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
})

const mount = () => act(async () => root.render(<SignalsPage />))
const click = (selector: string) => act(async () => (container.querySelector(selector) as HTMLButtonElement).click())

it('renders authenticated observations as analysis, never as an executed order', async () => {
  network.mockResolvedValue(reply({ signals: [signal()] }))
  await mount()

  expect(network).toHaveBeenCalledWith('/api/signals', expect.objectContaining({ signal: expect.any(AbortSignal) }))
  expect(container.textContent).toContain('ANALYSE')
  expect(container.textContent).toContain('Aucune exécution depuis cette vue')
  expect(container.textContent).toContain('BTC/USDT')
  expect(container.textContent).toContain('Confiance heuristique 72%')
  expect(container.textContent).not.toContain('Exécuté')

  await click('[data-testid="signal-row-signal-1"]')
  expect(container.querySelector('[data-testid="signal-row-signal-1"]')?.getAttribute('aria-expanded')).toBe('true')
  expect(container.textContent).toContain('Tendance et volume concordants.')
  expect(container.textContent).toContain('Technique')
  expect(container.textContent).toContain('Contributions publiques reçues (1/6)')
  expect(container.textContent).not.toContain('privé')
})

it('fails closed on HTTP and malformed payloads instead of showing a verified empty state', async () => {
  network.mockResolvedValueOnce(reply({}, 503)).mockResolvedValueOnce(reply({ unexpected: [] }))
  await mount()
  expect(container.querySelector('[role="alert"]')).not.toBeNull()
  expect(container.textContent).toContain('Aucun résultat vide n’est supposé')
  expect(container.textContent).not.toContain('Aucune observation active n’a été renvoyée')

  await click('[role="alert"] button')
  expect(container.querySelector('[role="alert"]')).not.toBeNull()
  expect(container.textContent).toContain('réponse reçue est illisible')
})

it('distinguishes a real empty response from filtered results and rejected records', async () => {
  network.mockResolvedValueOnce(reply({ signals: [] })).mockResolvedValueOnce(reply({ signals: [signal(), { confidence: 1 }] }))
  await mount()
  expect(container.textContent).toContain('Aucune observation active n’a été renvoyée par le serveur')

  await click('[data-testid="signals-refresh"]')
  expect(container.textContent).toContain('1 observation illisible écartée')
  const direction = container.querySelector('[data-testid="filter-direction"]') as HTMLSelectElement
  await act(async () => { direction.value = 'SELL'; direction.dispatchEvent(new Event('change', { bubbles: true })) })
  expect(container.textContent).toContain('Aucune observation reçue ne correspond à ces filtres')
})

it('blocks duplicate reads while pending and aborts the in-flight request on unmount', async () => {
  let resolve!: (value: unknown) => void
  network.mockReturnValue(new Promise((done) => { resolve = done }))
  await mount()
  const refresh = container.querySelector('[data-testid="signals-refresh"]') as HTMLButtonElement
  expect(refresh.disabled).toBe(true)
  await act(async () => refresh.click())
  expect(network).toHaveBeenCalledTimes(1)
  const abortSignal = network.mock.calls[0][1].signal as AbortSignal

  await act(async () => root.render(<p>Autre écran</p>))
  expect(abortSignal.aborted).toBe(true)
  await act(async () => resolve(reply({ signals: [signal()] })))
  expect(container.textContent).toBe('Autre écran')
})

it('labels unknown freshness without inventing an active engine state', async () => {
  network.mockResolvedValue(reply({ signals: [signal({ expires_at: null })] }))
  await mount()
  expect(container.textContent).toContain('Fraîcheur inconnue')
  expect(container.textContent).not.toContain('Moteur actif')
})

it('never classifies future creation or reversed validity as active', () => {
  const now = Date.parse('2026-10-20T18:30:00.000Z')
  const futureCreation = parseSignalsPayload({ signals: [signal({
    created_at: '2026-10-20T18:31:00.000Z',
    expires_at: '2026-10-20T18:32:00.000Z',
  })] }, now)
  const reversedValidity = parseSignalsPayload({ signals: [signal({
    created_at: '2026-10-20T18:29:00.000Z',
    expires_at: '2026-10-20T18:28:00.000Z',
  })] }, now)

  expect(futureCreation.signals[0]).toMatchObject({
    freshness: 'unknown',
    createdAt: '2026-10-20T18:31:00.000Z',
    expiresAt: '2026-10-20T18:32:00.000Z',
  })
  expect(reversedValidity.signals[0]).toMatchObject({
    freshness: 'unknown',
    createdAt: '2026-10-20T18:29:00.000Z',
    expiresAt: '2026-10-20T18:28:00.000Z',
  })
})

it('keeps a missing expiry explicit instead of inventing a validity duration', () => {
  const parsed = parseSignalsPayload({ signals: [signal({ expires_at: null })] }, Date.parse('2026-10-20T18:30:00.000Z'))

  expect(parsed.signals[0]).toMatchObject({ freshness: 'unknown', expiresAt: null })
})

import React, { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AlertsPage from './page'

let root: Root
let container: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const mount = () => act(async () => root.render(<AlertsPage />))
const click = (selector: string) =>
  act(async () => (container.querySelector(selector) as HTMLButtonElement).click())

function inputValue(selector: string, value: string) {
  const input = container.querySelector(selector) as HTMLInputElement
  return act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('alertes — frontière de démo et accessibilité', () => {
  it('annonce une démo locale sans API, notification, persistance ni ordre', async () => {
    await mount()

    const boundary = container.querySelector('[data-testid="alerts-demo-boundary"]')
    expect(boundary?.getAttribute('role')).toBe('note')
    expect(boundary?.textContent).toContain('lecture seule vis-à-vis des fournisseurs')
    expect(boundary?.textContent).toContain('Aucune API fournisseur n’est appelée')
    expect(boundary?.textContent).toContain('exécution d’ordre n’est active')
    expect(container.textContent).toContain('Aucune alerte fictive active')
  })

  it('associe les champs, expose le type sélectionné et refuse une valeur invalide', async () => {
    await mount()
    await click('[data-testid="create-alert-btn"]')

    const dialog = container.querySelector('[role="dialog"]')
    expect(dialog?.getAttribute('aria-describedby')).toBe('create-alert-description')
    expect(container.querySelector('label[for="alert-pair"]')).not.toBeNull()
    expect(container.querySelector('label[for="alert-condition"]')).not.toBeNull()
    expect(container.querySelector('label[for="alert-value"]')).not.toBeNull()
    expect(container.querySelector('[data-testid="alert-type-price"]')?.getAttribute('aria-pressed')).toBe('true')

    const submit = container.querySelector('[data-testid="create-alert-submit"]') as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    await inputValue('[data-testid="alert-value-input"]', '-1')
    expect(submit.disabled).toBe(true)
    await inputValue('[data-testid="alert-value-input"]', '70000')
    expect(submit.disabled).toBe(false)
  })

  it('crée puis retire uniquement un scénario fictif local', async () => {
    await mount()
    await click('[data-testid="create-alert-btn"]')
    await inputValue('[data-testid="alert-value-input"]', '70000')
    await click('[data-testid="create-alert-submit"]')

    expect(container.textContent).toContain('Alertes fictives actives (1)')
    const remove = container.querySelector('[data-testid^="delete-alert-"]') as HTMLButtonElement
    expect(remove.getAttribute('aria-label')).toContain('Supprimer l’alerte fictive BTC/USDT')
    expect(container.querySelector('[data-testid^="toggle-alert-"]')?.getAttribute('aria-pressed')).toBe('true')

    await act(async () => remove.click())
    expect(container.textContent).toContain('Aucune alerte fictive active')
  })

  it('ferme au clavier et restaure le focus sur le déclencheur', async () => {
    await mount()
    const trigger = container.querySelector('[data-testid="create-alert-btn"]') as HTMLButtonElement
    trigger.focus()
    await act(async () => trigger.click())
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)))
    expect(document.activeElement?.getAttribute('aria-label')).toContain('Fermer')

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 400))
    })
    expect(container.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
})

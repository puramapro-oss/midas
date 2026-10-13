import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { RegisterForm } from './RegisterForm'
let root: Root
let container: HTMLDivElement
beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  container = document.createElement('div'); document.body.append(container); root = createRoot(container)
})
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals() })
const props = {
  fullName: '', email: '', password: '', confirmPassword: '', acceptCgu: false,
  showPassword: false, showConfirm: false, loading: false, errors: {},
  onSubmit: vi.fn(), onFullNameChange: vi.fn(), onEmailChange: vi.fn(), onPasswordChange: vi.fn(),
  onConfirmPasswordChange: vi.fn(), onAcceptCguChange: vi.fn(), onShowPasswordChange: vi.fn(), onShowConfirmChange: vi.fn(),
}
async function render(overrides = {}) { await act(async () => root.render(createElement(RegisterForm, { ...props, ...overrides }))) }
function element(selector: string) {
  const found = container.querySelector<HTMLElement>(selector)
  expect(found).not.toBeNull(); return found!
}
test('visible labels, invalid field descriptions and named visibility controls', async () => {
  await render({ errors: { email: 'Email invalide', password: 'Mot de passe invalide' } })
  const email = element('#register-email')
  expect(email.getAttribute('aria-invalid')).toBe('true')
  expect(document.getElementById(email.getAttribute('aria-describedby')!)?.textContent).toBe('Email invalide')
  for (const id of ['fullname','email','password','confirm']) expect(element(`label[for="register-${id}"]`).textContent?.trim()).toBeTruthy()
  await act(async () => element('button[aria-label="Afficher le mot de passe"]').click())
  expect(props.onShowPasswordChange).toHaveBeenCalledWith(true)
  expect(element('button[aria-label="Afficher la confirmation du mot de passe"]').getAttribute('aria-pressed')).toBe('false')
})
test('consent exposes its label and checked state without disabling legal links', async () => {
  await render()
  const consent = element('[role="checkbox"]')
  expect(element('#'+consent.getAttribute('aria-labelledby')).textContent).toContain('accepte les')
  expect(consent.getAttribute('aria-checked')).toBe('false')
  await act(async () => consent.click())
  expect(props.onAcceptCguChange).toHaveBeenCalledWith(true)
  await render({ acceptCgu: true })
  expect(consent.getAttribute('aria-checked')).toBe('true')
  for (const [name, href] of [['CGU','/legal/cgu'],['CGV','/legal/cgv'],['Politique de Confidentialite','/legal/privacy']])
    expect(element(`a[href="${href}"]`).textContent?.trim()).toBe(name)
})

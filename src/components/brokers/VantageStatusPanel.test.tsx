// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VantageStatusPanel } from './VantageStatusPanel';

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  container = document.createElement('div');
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

describe('VantageStatusPanel', () => {
  it('states that MetaApi is retired and does not call the provider', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await act(async () => root.render(<VantageStatusPanel />));
    expect(container.textContent).toContain('MetaApi retiré');
    expect(container.textContent).toContain('La connexion et l’enregistrement des identifiants Capital.com restent à confirmer.');
    expect(container.textContent).not.toContain('identifiants déjà enregistrés');
    expect(container.querySelector('button')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

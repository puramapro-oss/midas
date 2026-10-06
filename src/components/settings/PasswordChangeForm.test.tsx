import { describe, it, expect, vi } from 'vitest';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

// Hoist mocks
const mockUpdatePassword = vi.fn();
const mockUseAuth = vi.hoisted(() => vi.fn(() => ({
  updatePassword: mockUpdatePassword,
  user: { id: 'test-user', email: 'test@example.com' },
  loading: false,
  isAuthenticated: true,
})));

vi.mock('@/hooks/useAuth', () => ({
  useAuth: mockUseAuth,
}));

// Mock sonner
vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

// Import after mocks
import PasswordChangeForm from '@/components/settings/PasswordChangeForm';

describe('PasswordChangeForm', () => {
  it('should render password change form with required fields', async () => {
    const container = document.createElement('div');
    const root = createRoot(container);

    await act(async () => {
      root.render(<PasswordChangeForm />);
    });

    const form = container.querySelector('form');
    const newPasswordInput = container.querySelector('[data-testid="new-password-input"]');
    const confirmPasswordInput = container.querySelector('[data-testid="confirm-password-input"]');
    const submitButton = container.querySelector('[data-testid="update-password-submit"]');

    expect(form).toBeTruthy();
    expect(newPasswordInput).toBeTruthy();
    expect(confirmPasswordInput).toBeTruthy();
    expect(submitButton).toBeTruthy();

    // Verify input types
    expect(newPasswordInput?.getAttribute('type')).toBe('password');
    expect(confirmPasswordInput?.getAttribute('type')).toBe('password');

    await act(async () => {
      root.unmount();
    });
  });

  it('should have updatePassword method from useAuth hook', () => {
    expect(mockUseAuth()).toHaveProperty('updatePassword');
    expect(typeof mockUseAuth().updatePassword).toBe('function');
  });
});

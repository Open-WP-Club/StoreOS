import { describe, it, expect, vi } from 'vitest';

describe('saved language at startup', () => {
  it('is pushed to tx() when the store hydrates', async () => {
    vi.resetModules();
    localStorage.setItem(
      'woocommerce-app-settings',
      JSON.stringify({ state: { language: 'bg' }, version: 0 })
    );
    const i18n = await import('../../utils/i18n');
    i18n.setCurrentLanguage('en');
    await import('../appSettingsStore');
    expect(i18n.getCurrentLanguage()).toBe('bg');
    localStorage.clear();
  });
});

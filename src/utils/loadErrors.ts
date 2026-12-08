import type { ToastAction } from '../hooks/useToast';
import { tx } from './i18n';

export function isInvalidCredentials(result: { code?: string }): boolean {
  return result.code === 'invalid_credentials';
}

export function loadFailureMessage(what: string, result: { code?: string }): string {
  return isInvalidCredentials(result)
    ? tx('misc.invalidCredentials', what)
    : tx('misc.loadFailed', what);
}

/** Toast action that jumps to the Setup page (for invalid_credentials failures). */
export function openSetupAction(navigate: (to: string) => void): ToastAction {
  return { label: tx('settings.openSetup'), onClick: () => navigate('/setup') };
}

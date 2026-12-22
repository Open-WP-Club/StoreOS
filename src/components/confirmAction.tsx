import { createRoot } from 'react-dom/client';
import ConfirmDialog from './ConfirmDialog';
import useAppSettings, { isAppLocked } from '../stores/appSettingsStore';

type Options = Pick<
  React.ComponentProps<typeof ConfirmDialog>,
  'title' | 'message' | 'confirmLabel' | 'cancelLabel' | 'variant'
>;

/** Promise-based replacement for window.confirm, rendered with ConfirmDialog. */
export function confirmAction(options: Options): Promise<boolean> {
  if (isAppLocked()) return Promise.resolve(false);
  return new Promise((resolve) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const dismiss = (): void => done(false);
    // the dialog lives outside the inert wrapper: locking the app cancels it
    const unsubscribe = useAppSettings.subscribe(() => {
      if (isAppLocked()) done(false);
    });
    const done = (ok: boolean): void => {
      unsubscribe();
      window.removeEventListener('hashchange', dismiss);
      root.unmount();
      host.remove();
      resolve(ok);
    };
    // leaving the page cancels: the dialog lives outside the router
    window.addEventListener('hashchange', dismiss);
    root.render(
      <ConfirmDialog
        {...options}
        isOpen
        onConfirm={() => done(true)}
        onCancel={() => done(false)}
      />
    );
  });
}

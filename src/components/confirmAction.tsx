import { createRoot } from 'react-dom/client';
import ConfirmDialog from './ConfirmDialog';

type Options = Pick<
  React.ComponentProps<typeof ConfirmDialog>,
  'title' | 'message' | 'confirmLabel' | 'cancelLabel' | 'variant'
>;

/** Promise-based replacement for window.confirm, rendered with ConfirmDialog. */
export function confirmAction(options: Options): Promise<boolean> {
  return new Promise((resolve) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    const done = (ok: boolean): void => {
      root.unmount();
      host.remove();
      resolve(ok);
    };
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

import React from 'react';
import ReactDOM from 'react-dom/client';
import { installWailsBridge } from './platform/wails';
import { initSecureStorage, secureStorageFailed } from './utils/secureStorage';
import { bg, en } from './utils/locales';
import './index.css';

installWailsBridge();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element not found');
}

// The language is in the settings that could not be read, so both are shown.
function Locked(): React.ReactElement {
  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-4 bg-white p-8 text-center text-gray-900 dark:bg-gray-900 dark:text-gray-100"
    >
      <p className="max-w-xl">{bg['common.secureStorageLocked']}</p>
      <p className="max-w-xl" lang="en">
        {en['common.secureStorageLocked']}
      </p>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>
        {bg['common.tryAgain']} / {en['common.tryAgain']}
      </button>
    </div>
  );
}

// The stores read their persisted state when imported, so App is imported only after decryption.
// Anything undecryptable keeps the app closed: starting on defaults would drop the PIN lock.
async function boot(container: HTMLElement): Promise<void> {
  await initSecureStorage();
  const Root = secureStorageFailed() ? Locked : (await import('./App')).default;
  ReactDOM.createRoot(container).render(
    <React.StrictMode>
      <Root />
    </React.StrictMode>
  );
}

void boot(rootElement);

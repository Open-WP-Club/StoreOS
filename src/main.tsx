import React from 'react';
import ReactDOM from 'react-dom/client';
import { installWailsBridge } from './platform/wails';
import { initSecureStorage } from './utils/secureStorage';
import './index.css';

installWailsBridge();

const rootElement = document.getElementById('root');

if (!rootElement) {
  throw new Error('Root element not found');
}

// The stores read their persisted state when imported, so App is imported only after decryption.
void initSecureStorage()
  .then(() => import('./App'))
  .then(({ default: App }) => {
    ReactDOM.createRoot(rootElement).render(
      <React.StrictMode>
        <App />
      </React.StrictMode>
    );
  });

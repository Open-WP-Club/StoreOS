// window.electronAPI (the bridge name kept from the Electron app) on top of Wails. Parts not ported yet are left out; the UI checks for them.
import { installStoreProxy } from './storeProxy';

type Bridge = NonNullable<Window['electronAPI']>;

interface WailsHost {
  webkit?: { messageHandlers?: { external?: unknown } }; // WKWebView, WebKitGTK
  chrome?: { webview?: unknown }; // WebView2
}

// Go takes []byte as base64, for text and PDF bytes alike.
const base64 = (data: Blob | string | Uint8Array): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(new Blob([data as BlobPart]));
  });

export function installWailsBridge(): void {
  // The native message handler exists before any page script runs; browsers lack it.
  const host = window as unknown as WailsHost;
  if (window.electronAPI || !(host.webkit?.messageHandlers?.external || host.chrome?.webview)) {
    return;
  }

  installStoreProxy();

  // Imported only under Wails (it patches window on load). Loading it is also what lets Go
  // events reach the page.
  const runtime = import('@wailsio/runtime');

  const subscribe = <T>(name: string, callback: (data: T) => void): (() => void) => {
    let active = true;
    let off: (() => void) | undefined;
    void runtime.then(({ Events }) => {
      if (active) off = Events.On(name, (event) => callback(event.data as T));
    });
    return () => {
      active = false;
      off?.();
    };
  };
  // Methods of the App service (Go: internal/app). Wails names them <package path>.App.<Method>;
  // TestBindingPrefix in internal/app/name_test.go pins this prefix.
  const goApp = 'github.com/Open-WP-Club/StoreOS/internal/app.App.';
  const call = <T = unknown>(method: string, ...args: unknown[]): Promise<T> =>
    runtime.then(({ Call }) => Call.ByName(goApp + method, ...args) as Promise<T>);

  const chooseDir = (method: string) => () => call<string>(method).then((dir) => dir || null);

  const bridge: Pick<
    Bridge,
    | 'onClearCache'
    | 'onNotificationClicked'
    | 'showNotification'
    | 'openWpAdmin'
    | 'secureStorageAsync'
    | 'reports'
    | 'backups'
    | 'saveFile'
    | 'printWindow'
    | 'getPrinters'
    | 'receipt'
    | 'fiscal'
    | 'updater'
    | 'mcp'
  > = {
    mcp: {
      status: () => call('McpStatus'),
      enable: (lang) => call('McpEnable', lang),
      configure: (cfg, lang) => call('McpConfigure', cfg, lang),
      disable: () => call('McpDisable'),
      rotate: (lang) => call('McpRotate', lang),
      token: (lang) => call<string>('McpToken', lang),
      locked: () => call('McpLocked'),
      autoStart: () => call('McpAutoStart'),
      respond: (id, ok, data, error) => call<boolean>('McpRespond', id, ok, data, error),
      onCall: (callback) => subscribe('mcp:call', callback),
      onStatus: (callback) => subscribe('mcp:status', callback),
      onAudit: (callback) => subscribe('mcp:audit', callback),
    },
    reports: {
      getDir: chooseDir('ReportsDir'),
      chooseDir: chooseDir('ChooseReportsDir'),
      save: async (filename, data) => call('SaveReport', filename, await base64(data)),
    },
    backups: {
      getDir: chooseDir('BackupsDir'),
      chooseDir: chooseDir('ChooseBackupsDir'),
      save: (filename, data, keep) => call('SaveBackup', filename, data, keep),
      readLatest: () => call('ReadLatestBackup'),
    },
    fiscal: {
      sale: (payload) => call('FiscalSale', payload),
      report: (payload) => call('FiscalReport', payload),
    },
    updater: {
      getState: () => call('UpdaterGetState'),
      check: () => call<void>('UpdaterCheck'),
      download: () => call<void>('UpdaterDownload'),
      install: () => call<void>('UpdaterInstall'),
      onStatus: (callback) => subscribe('updater:status', callback),
    },
    printWindow: () => runtime.then(({ Window }) => Window.Print()),
    getPrinters: () => call<string[]>('GetPrinters').catch(() => []),
    receipt: {
      print: (payload) => call('ReceiptPrint', payload),
    },
    saveFile: async (filename, data) => call('SaveFile', filename, await base64(data)),
    secureStorageAsync: {
      encrypt: (text) => call<string>('SecureEncrypt', text),
      decrypt: (b64) => call<string>('SecureDecrypt', b64),
    },
    onClearCache: (callback) => subscribe('clear-cache', () => callback()),
    onNotificationClicked: (callback) => subscribe('notification-clicked', callback),
    showNotification: (payload) => {
      void call('ShowNotification', payload).catch(() => {});
    },
    openWpAdmin: (url) =>
      call('OpenWpAdmin', url).then(
        (opened) => opened === true,
        () => false
      ),
  };
  window.electronAPI = bridge;
}

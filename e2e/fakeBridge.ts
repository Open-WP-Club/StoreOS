import type { BrowserContext } from '@playwright/test';

/**
 * In-memory stand-in for the Wails bridge (`window.electronAPI`) so the web build runs in
 * Chromium. Calls land in these Node-side recorders (they survive page reloads), and tests assert
 * on them. Nothing here touches the keychain, the disk, printers or serial ports.
 */
export interface FakeBridge {
  /** What the "keychain" does: false makes every decrypt reject, like a locked/changed keychain. */
  decryptWorks: boolean;
  encryptCalls: number;
  /** Folder the fake "native dialog" returns, per kind. */
  dirs: { reports: string | null; backups: string | null };
  files: {
    /** `saveFile` (blob downloads): the "Save as" dialog result. */
    downloads: Array<{ name: string; data: Buffer }>;
    reports: Array<{ name: string; data: Buffer }>;
    backups: Array<{ name: string; data: string; keep: number }>;
  };
  prints: Array<{ html: string; printer: string | null; openDrawer: boolean }>;
  fiscal: Array<{ kind: 'sale' | 'report'; payload: unknown }>;
  notifications: Array<{ title: string; body: string; route?: string }>;
  wpAdmin: string[];
  printers: string[];
  /** Same transform the fake keychain applies; lets tests read what the app stored. */
  decrypt: (b64: string) => string;
}

const PREFIX = 'fake:'; // not real encryption, only "not the plaintext"

export function newFakeBridge(): FakeBridge {
  return {
    decryptWorks: true,
    encryptCalls: 0,
    dirs: { reports: null, backups: null },
    files: { downloads: [], reports: [], backups: [] },
    prints: [],
    fiscal: [],
    notifications: [],
    wpAdmin: [],
    printers: ['E2E Printer'],
    decrypt: (b64) => Buffer.from(b64.slice(PREFIX.length), 'base64').toString('utf8'),
  };
}

const bytes = (b64: unknown) => Buffer.from(String(b64), 'base64');

/** Install window.electronAPI (Wails shape: async secure storage, saveFile, printWindow). */
export async function installFakeBridge(context: BrowserContext, fake: FakeBridge): Promise<void> {
  await context.exposeBinding('__fakeBridge', (_src, method: string, ...args: unknown[]) => {
    const [a, b, c] = args;
    switch (method) {
      case 'SecureEncrypt':
        fake.encryptCalls++;
        return PREFIX + Buffer.from(String(a), 'utf8').toString('base64');
      case 'SecureDecrypt':
        if (!fake.decryptWorks) throw new Error('keychain unavailable');
        return fake.decrypt(String(a));
      case 'ReportsDir':
        return fake.dirs.reports ?? '';
      case 'ChooseReportsDir':
        return fake.dirs.reports ?? '';
      case 'BackupsDir':
        return fake.dirs.backups ?? '';
      case 'ChooseBackupsDir':
        return fake.dirs.backups ?? '';
      case 'SaveReport':
        if (!fake.dirs.reports) return { success: false, error: 'no folder' };
        fake.files.reports.push({ name: String(a), data: bytes(b) });
        return { success: true, path: `${fake.dirs.reports}/${a}` };
      case 'SaveBackup':
        if (!fake.dirs.backups) return { success: false, error: 'no folder' };
        fake.files.backups.push({ name: String(a), data: String(b), keep: Number(c) });
        return { success: true, path: `${fake.dirs.backups}/${a}` };
      case 'ReadLatestBackup': {
        const last = fake.files.backups.at(-1);
        return last
          ? { success: true, name: last.name, data: last.data }
          : { success: false, error: 'none' };
      }
      case 'SaveFile':
        fake.files.downloads.push({ name: String(a), data: bytes(b) });
        return null;
      case 'GetPrinters':
        return fake.printers;
      case 'ReceiptPrint':
        fake.prints.push(a as FakeBridge['prints'][number]);
        return { success: true };
      case 'FiscalSale':
        fake.fiscal.push({ kind: 'sale', payload: a });
        return { success: true };
      case 'FiscalReport':
        fake.fiscal.push({ kind: 'report', payload: a });
        return { success: true };
      case 'ShowNotification':
        fake.notifications.push(a as FakeBridge['notifications'][number]);
        return null;
      case 'OpenWpAdmin':
        fake.wpAdmin.push(String(a));
        return true;
      default:
        throw new Error(`fake bridge: unhandled ${method}`);
    }
  });

  // Runs before any page script, so main.tsx sees a ready bridge and skips installWailsBridge().
  await context.addInitScript(() => {
    type Call = (method: string, ...args: unknown[]) => Promise<unknown>;
    const call = (window as unknown as { __fakeBridge: Call }).__fakeBridge;
    const base64 = (data: Blob | string | Uint8Array): Promise<string> =>
      new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(',')[1] ?? '');
        r.onerror = () => reject(r.error);
        r.readAsDataURL(new Blob([data as BlobPart]));
      });
    const off = () => () => {};
    const dir = (m: string) => () => call(m).then((d) => (d as string) || null);
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      onClearCache: off,
      onNotificationClicked: off,
      showNotification: (p: unknown) => void call('ShowNotification', p),
      openWpAdmin: (u: string) => call('OpenWpAdmin', u),
      reports: {
        getDir: dir('ReportsDir'),
        chooseDir: dir('ChooseReportsDir'),
        save: async (name: string, data: string | Uint8Array) =>
          call('SaveReport', name, await base64(data)),
      },
      backups: {
        getDir: dir('BackupsDir'),
        chooseDir: dir('ChooseBackupsDir'),
        save: (name: string, data: string, keep: number) => call('SaveBackup', name, data, keep),
        readLatest: () => call('ReadLatestBackup'),
      },
      saveFile: async (name: string, data: Blob) =>
        void (await call('SaveFile', name, await base64(data))),
      printWindow: async () => {},
      getPrinters: () => call('GetPrinters'),
      receipt: { print: (p: unknown) => call('ReceiptPrint', p) },
      fiscal: {
        sale: (p: unknown) => call('FiscalSale', p),
        report: (p: unknown) => call('FiscalReport', p),
      },
      updater: {
        getState: async () => null,
        check: async () => {},
        download: async () => {},
        install: async () => {},
        onStatus: off,
      },
      secureStorageAsync: {
        encrypt: (t: string) => call('SecureEncrypt', t),
        decrypt: (b: string) => call('SecureDecrypt', b),
      },
    };
  });
}

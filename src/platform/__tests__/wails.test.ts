import { installWailsBridge } from '../wails';

const runtime = vi.hoisted(() => ({
  listeners: new Map<string, Set<(event: { data: unknown }) => void>>(),
  byName: vi.fn(),
  windowPrint: vi.fn(),
}));

vi.mock('@wailsio/runtime', () => ({
  Events: {
    On: (name: string, cb: (event: { data: unknown }) => void) => {
      const set = runtime.listeners.get(name) ?? new Set();
      runtime.listeners.set(name, set.add(cb));
      return () => set.delete(cb);
    },
  },
  Call: { ByName: runtime.byName },
  Window: { Print: runtime.windowPrint },
}));

const emit = (name: string, data?: unknown): void =>
  runtime.listeners.get(name)?.forEach((cb) => cb({ data }));
// Wails' name for the Go App service (internal/app); TestBindingPrefix pins the Go side.
const APP = 'github.com/Open-WP-Club/StoreOS/internal/app.App.';
const loaded = () => vi.dynamicImportSettled();

describe('installWailsBridge', () => {
  beforeEach(() => {
    runtime.listeners.clear();
    runtime.byName.mockResolvedValue(true);
    delete window.electronAPI;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    delete window.electronAPI;
  });

  const underWails = () => {
    vi.stubGlobal('webkit', { messageHandlers: { external: { postMessage: vi.fn() } } });
    installWailsBridge();
    return window.electronAPI!;
  };

  it('does nothing outside Wails', () => {
    installWailsBridge();
    expect(window.electronAPI).toBeUndefined();
  });

  it('leaves an existing bridge alone', () => {
    const electron = {} as NonNullable<Window['electronAPI']>;
    window.electronAPI = electron;
    expect(underWails()).toBe(electron);
  });

  it('delivers Go events until unsubscribed', async () => {
    const api = underWails();
    const cleared = vi.fn();
    const clicked = vi.fn();
    const off = api.onClearCache(cleared);
    api.onNotificationClicked(clicked);
    await loaded();
    emit('clear-cache');
    emit('notification-clicked', { route: '/orders/1' });
    off();
    emit('clear-cache');
    expect(cleared).toHaveBeenCalledTimes(1);
    expect(clicked).toHaveBeenCalledWith({ route: '/orders/1' });
  });

  it('never subscribes when unsubscribed before the runtime loads', async () => {
    const cleared = vi.fn();
    underWails().onClearCache(cleared)();
    await loaded();
    emit('clear-cache');
    expect(cleared).not.toHaveBeenCalled();
  });

  it('forwards calls to the Go service and omits what is not implemented', async () => {
    const api = underWails();
    api.showNotification({ title: 't', body: 'b' });
    await expect(api.openWpAdmin('https://shop.test/wp-admin')).resolves.toBe(true);
    expect(runtime.byName).toHaveBeenCalledWith(APP + 'ShowNotification', {
      title: 't',
      body: 'b',
    });
    expect(runtime.byName).toHaveBeenCalledWith(APP + 'OpenWpAdmin', 'https://shop.test/wp-admin');
    runtime.byName.mockRejectedValue(new Error('boom'));
    await expect(api.openWpAdmin('https://shop.test')).resolves.toBe(false);
    expect(Object.keys(api).sort()).toEqual([
      'backups',
      'fiscal',
      'getPrinters',
      'mcp',
      'onClearCache',
      'onNotificationClicked',
      'openWpAdmin',
      'printWindow',
      'receipt',
      'reports',
      'saveFile',
      'secureStorageAsync',
      'showNotification',
      'updater',
    ]);
  });

  it('maps printing: printers, receipts and the native window print', async () => {
    const api = underWails();
    runtime.byName.mockResolvedValue(['Thermal']);
    await expect(api.getPrinters()).resolves.toEqual(['Thermal']);
    const payload = { html: '<p>x</p>', printer: 'Thermal', openDrawer: true };
    runtime.byName.mockResolvedValue({ success: true });
    await expect(api.receipt.print(payload)).resolves.toEqual({ success: true });
    expect(runtime.byName).toHaveBeenCalledWith(APP + 'ReceiptPrint', payload);
    runtime.byName.mockRejectedValue(new Error('boom'));
    await expect(api.getPrinters()).resolves.toEqual([]);
    await api.printWindow!();
    expect(runtime.windowPrint).toHaveBeenCalled();
  });

  it('maps the updater to the Go service', async () => {
    const api = underWails();
    runtime.byName.mockResolvedValue(null);
    await api.updater.check();
    await api.updater.download();
    await api.updater.install();
    await api.updater.getState();
    expect(runtime.byName.mock.calls.map((c) => c[0])).toEqual([
      APP + 'UpdaterCheck',
      APP + 'UpdaterDownload',
      APP + 'UpdaterInstall',
      APP + 'UpdaterGetState',
    ]);
  });

  it('mcp bridge maps to App.Mcp* methods and mcp:* events', async () => {
    const mcp = underWails().mcp!;
    const cfg = {
      store_ids: ['s1'],
      show_personal_data: false,
      allow_writes: false,
      start_at_launch: false,
      idle_minutes: 30,
      port: 0,
    };
    await mcp.status();
    await mcp.enable('bg');
    await mcp.configure(cfg, 'en');
    await mcp.disable();
    await mcp.rotate('en');
    await mcp.token('bg');
    await mcp.locked();
    await mcp.autoStart();
    await mcp.respond('a'.repeat(32), true, '[]', '');
    expect(runtime.byName.mock.calls).toEqual([
      [APP + 'McpStatus'],
      [APP + 'McpEnable', 'bg'],
      [APP + 'McpConfigure', cfg, 'en'],
      [APP + 'McpDisable'],
      [APP + 'McpRotate', 'en'],
      [APP + 'McpToken', 'bg'],
      [APP + 'McpLocked'],
      [APP + 'McpAutoStart'],
      [APP + 'McpRespond', 'a'.repeat(32), true, '[]', ''],
    ]);
    const got: unknown[] = [];
    mcp.onCall((c) => got.push(['call', c]));
    mcp.onStatus((s) => got.push(['status', s]));
    mcp.onAudit((a) => got.push(['audit', a]));
    await loaded();
    emit('mcp:call', 1);
    emit('mcp:status', 2);
    emit('mcp:audit', 3);
    expect(got).toEqual([
      ['call', 1],
      ['status', 2],
      ['audit', 3],
    ]);
  });

  it('sends reports and downloads as base64, and maps "no folder" to null', async () => {
    const api = underWails();
    await api.reports.save('a.pdf', new Uint8Array([0, 255, 16]));
    expect(runtime.byName).toHaveBeenCalledWith(APP + 'SaveReport', 'a.pdf', 'AP8Q');
    await api.saveFile!('a.csv', new Blob(['ß']));
    expect(runtime.byName).toHaveBeenCalledWith(APP + 'SaveFile', 'a.csv', 'w58=');
    await api.backups.save('b.json', '{}', 3);
    expect(runtime.byName).toHaveBeenCalledWith(APP + 'SaveBackup', 'b.json', '{}', 3);
    runtime.byName.mockResolvedValue('');
    await expect(api.reports.getDir()).resolves.toBeNull();
    await expect(api.backups.chooseDir()).resolves.toBeNull();
  });
});

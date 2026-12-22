import useStoreConfig from '../../stores/storeConfigStore';
import useAppSettings from '../../stores/appSettingsStore';
import useSettings from '../../stores/settingsStore';
import useTheme from '../../stores/themeStore';
import useOffline from '../../stores/offlineStore';
import {
  createBackup,
  encryptCredentials,
  decryptCredentials,
  readBackupFile,
  restoreBackup,
  unsyncedWork,
} from '../backup';

// Upgrade path from the Electron app: export with a passphrase there, import into a fresh app here.
const store = {
  id: 's1',
  name: 'Shop',
  url: 'https://example.com',
  consumerKey: 'ck_test_abc',
  consumerSecret: 'cs_test_xyz',
  createdAt: '2024-01-01',
  loadingSettings: {},
};

const freshApp = () => {
  useStoreConfig.setState({ stores: [], currentStoreId: null });
  useAppSettings.setState({ language: 'bg', pinEnabled: false, pinCode: null });
  useSettings.setState({ lowStockThreshold: 5, autoRefresh: false });
  useTheme.setState({ theme: 'light' });
  useOffline.setState({ pendingOperations: [] });
  localStorage.clear();
};

describe('backup round trip into a fresh app', () => {
  it('brings back stores with API keys, settings and the queue (file in, passphrase)', async () => {
    useStoreConfig.setState({ stores: [store as never], currentStoreId: 's1' });
    useAppSettings.setState({ language: 'en', pinEnabled: true, pinCode: 'salted-hash' });
    useSettings.setState({ lowStockThreshold: 12, autoRefresh: true });
    useTheme.setState({ theme: 'dark' });
    useOffline.getState().addPendingOperation('update_stock', { id: 1 }, 's1');

    const file = JSON.stringify(
      await encryptCredentials(createBackup({ includeProducts: false }), 'correct horse')
    );
    expect(file).not.toContain('ck_test_abc');
    expect(file).not.toContain('cs_test_xyz');

    freshApp();
    const read = await readBackupFile(new File([file], 'backup.json'));
    await expect(decryptCredentials(read, 'wrong')).rejects.toThrow();
    const result = restoreBackup(await decryptCredentials(read, 'correct horse'));

    expect(result.success).toBe(true);
    const restored = useStoreConfig.getState();
    expect(restored.currentStoreId).toBe('s1');
    expect(restored.stores[0]).toMatchObject({
      url: 'https://example.com',
      consumerKey: 'ck_test_abc',
      consumerSecret: 'cs_test_xyz',
    });
    expect(useAppSettings.getState()).toMatchObject({
      language: 'en',
      pinEnabled: true,
      pinCode: 'salted-hash',
    });
    expect(useSettings.getState()).toMatchObject({ lowStockThreshold: 12, autoRefresh: true });
    expect(useTheme.getState().theme).toBe('dark');
    expect(useOffline.getState().pendingOperations).toHaveLength(1);
  });

  it('a backup made without a passphrase restores stores with empty keys (the UI warns)', async () => {
    useStoreConfig.setState({ stores: [store as never], currentStoreId: 's1' });
    const file = JSON.stringify(createBackup({ includeProducts: false }));
    freshApp();
    restoreBackup(await readBackupFile(new File([file], 'backup.json')));
    expect(useStoreConfig.getState().stores[0]?.consumerKey).toBe('');
  });
});

describe('unsyncedWork', () => {
  beforeEach(freshApp);

  it('is zero on a clean app, also with an unreadable POS list', () => {
    expect(unsyncedWork()).toEqual({ operations: 0, posSales: 0 });
    localStorage.setItem('pos_recent_transactions', '{not json');
    expect(unsyncedWork()).toEqual({ operations: 0, posSales: 0 });
  });

  it('counts queued operations and pending POS sales', () => {
    useOffline.getState().addPendingOperation('create_order', { clientId: 'c1' }, 's1');
    localStorage.setItem(
      'pos_recent_transactions',
      JSON.stringify([
        { clientId: 'c1', pending: true },
        { clientId: 'c0', pending: false },
      ])
    );
    expect(unsyncedWork()).toEqual({ operations: 1, posSales: 1 });
  });
});

describe('POS and receipt settings in the backup', () => {
  it('carries non-secret settings and note templates, never the fiscal device config', async () => {
    useAppSettings.setState({
      receiptVatRate: 9,
      maxDiscountPercent: 15,
      openCashDrawer: true,
      autoPrintReceipt: true,
      noteTemplates: [{ id: 't1', text: 'Shipped' }] as never,
      fiscal: { ...useAppSettings.getState().fiscal, password: 'fiscal-secret' } as never,
    });
    const file = JSON.stringify(createBackup({ includeProducts: false }));
    expect(file).not.toContain('fiscal-secret');
    useAppSettings.setState({ receiptVatRate: 0, maxDiscountPercent: 100, noteTemplates: [] });
    restoreBackup(await readBackupFile(new File([file], 'b.json')));
    expect(useAppSettings.getState()).toMatchObject({
      receiptVatRate: 9,
      maxDiscountPercent: 15,
      openCashDrawer: true,
      autoPrintReceipt: true,
      noteTemplates: [{ id: 't1', text: 'Shipped' }],
    });
  });

  it('an older backup without them leaves the current values alone', async () => {
    useAppSettings.setState({ receiptVatRate: 20 });
    const backup = createBackup({ includeProducts: false });
    delete backup.data.appSettings?.receiptVatRate;
    restoreBackup(backup);
    expect(useAppSettings.getState().receiptVatRate).toBe(20);
  });
});

describe('scanner settings in the backup', () => {
  const restoreWith = (patch: Record<string, unknown>) => {
    const backup = createBackup({ includeProducts: false });
    Object.assign(backup.data.appSettings as object, patch);
    restoreBackup(JSON.parse(JSON.stringify(backup)));
    return useAppSettings.getState();
  };
  beforeEach(() => useAppSettings.setState({ scannerEnabled: true, scannerMaxGapMs: 50 }));

  it('restores scannerEnabled/scannerMaxGapMs and clamps invalid values', () => {
    expect(restoreWith({ scannerEnabled: false, scannerMaxGapMs: 120 })).toMatchObject({
      scannerEnabled: false,
      scannerMaxGapMs: 120,
    });
    expect(restoreWith({ scannerMaxGapMs: 999 }).scannerMaxGapMs).toBe(200);
    expect(restoreWith({ scannerMaxGapMs: 3 }).scannerMaxGapMs).toBe(20);
    // Junk is "left alone" (the current non-default value stays), not reset to the default.
    useAppSettings.setState({ scannerEnabled: false, scannerMaxGapMs: 130 });
    expect(restoreWith({ scannerMaxGapMs: 'x', scannerEnabled: 'x' })).toMatchObject({
      scannerEnabled: false,
      scannerMaxGapMs: 130,
    });
  });
});

describe('hostile backup file: new app-settings fields', () => {
  const restoreWith = (patch: Record<string, unknown>) => {
    const backup = createBackup({ includeProducts: false });
    Object.assign(backup.data.appSettings as object, { pinCode: 'h', ...patch });
    restoreBackup(JSON.parse(JSON.stringify(backup)));
    return useAppSettings.getState();
  };
  beforeEach(() => {
    useAppSettings.setState({
      receiptVatRate: 20,
      maxDiscountPercent: 30,
      autoPrintReceipt: false,
      openCashDrawer: false,
      noteTemplates: [],
      pinLength: 4,
    });
  });

  it.each([['6'], [1e10], [-4], [2], [3], [7], [12], [4.5], [null], [NaN], [{}]])(
    'pinLength %j becomes unknown (0), never a lockout or a short PIN',
    (bad) => {
      expect(restoreWith({ pinLength: bad }).pinLength).toBe(0);
    }
  );

  it('scanner fields: junk is ignored, numbers clamped to 20-200', () => {
    useAppSettings.setState({ scannerEnabled: false, scannerMaxGapMs: 90 });
    expect(restoreWith({ scannerEnabled: 'yes', scannerMaxGapMs: { a: 1 } })).toMatchObject({
      scannerEnabled: false,
      scannerMaxGapMs: 90,
    });
    expect(restoreWith({ scannerMaxGapMs: Infinity }).scannerMaxGapMs).toBe(90);
    expect(restoreWith({ scannerMaxGapMs: 1e9 }).scannerMaxGapMs).toBe(200);
    expect(restoreWith({ scannerMaxGapMs: -5 }).scannerMaxGapMs).toBe(20);
  });

  it.each([4, 5, 6])('pinLength %i is kept', (ok) => {
    expect(restoreWith({ pinLength: ok }).pinLength).toBe(ok);
  });

  it('numbers: non-numbers and non-finite are ignored, the rest clamped to 0-100', () => {
    expect(restoreWith({ maxDiscountPercent: 1e9, receiptVatRate: -5 })).toMatchObject({
      maxDiscountPercent: 100,
      receiptVatRate: 0,
    });
    expect(restoreWith({ maxDiscountPercent: '50', receiptVatRate: null })).toMatchObject({
      maxDiscountPercent: 100, // unchanged from the previous restore
      receiptVatRate: 0,
    });
    useAppSettings.setState({ maxDiscountPercent: 30, receiptVatRate: 20 });
    expect(restoreWith({ maxDiscountPercent: Infinity, receiptVatRate: 'x' })).toMatchObject({
      maxDiscountPercent: 30,
      receiptVatRate: 20,
    });
  });

  it('booleans: only real booleans change anything (null, strings, numbers are ignored)', () => {
    const s = restoreWith({ autoPrintReceipt: 'true', openCashDrawer: 1, receiptShowLogo: null });
    expect(s.autoPrintReceipt).toBe(false);
    expect(s.openCashDrawer).toBe(false);
    expect(restoreWith({ autoPrintReceipt: true }).autoPrintReceipt).toBe(true);
  });

  it('noteTemplates: arrays of well-formed entries only, bounded', () => {
    expect(restoreWith({ noteTemplates: 'x' }).noteTemplates).toEqual([]);
    const s = restoreWith({
      noteTemplates: [
        { id: 'a', text: '  ok  ' },
        { id: 1, text: 'bad id' },
        { id: 'b', text: 5 },
        { id: 'c', text: '   ' },
        null,
        'str',
        { id: 'd', text: 'x'.repeat(5000) },
        { id: 'e'.repeat(100), text: 'long id' },
      ],
    });
    expect(s.noteTemplates.map((n) => n.id)).toEqual(['a', 'd']);
    expect(s.noteTemplates[0]?.text).toBe('ok');
    expect(s.noteTemplates[1]?.text).toHaveLength(500);
    const many = Array.from({ length: 500 }, (_, i) => ({ id: `i${i}`, text: 't' }));
    expect(restoreWith({ noteTemplates: many }).noteTemplates).toHaveLength(100);
  });
});

describe('csvExcelSepLine in a backup', () => {
  it.each([['no'], [0], [null], [{}]])('hostile value %j is ignored', (bad) => {
    useAppSettings.setState({ csvExcelSepLine: false });
    const backup = createBackup({ includeProducts: false });
    Object.assign(backup.data.appSettings as object, { pinCode: 'h', csvExcelSepLine: bad });
    restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect(useAppSettings.getState().csvExcelSepLine).toBe(false);
  });

  it('a boolean is restored', () => {
    useAppSettings.setState({ csvExcelSepLine: true });
    const backup = createBackup({ includeProducts: false });
    Object.assign(backup.data.appSettings as object, { pinCode: 'h', csvExcelSepLine: false });
    restoreBackup(JSON.parse(JSON.stringify(backup)));
    expect(useAppSettings.getState().csvExcelSepLine).toBe(false);
  });
});

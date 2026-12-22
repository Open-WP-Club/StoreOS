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

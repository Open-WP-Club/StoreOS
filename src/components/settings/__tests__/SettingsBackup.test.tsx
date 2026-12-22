import { vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SettingsBackup, { reloadWhenSaved } from '../SettingsBackup';
import { createSecureStorage } from '../../../utils/secureStorage';
import useOffline from '../../../stores/offlineStore';
import * as backup from '../../../utils/backup';
import useAppSettings from '../../../stores/appSettingsStore';

beforeEach(() => {
  useOffline.setState({ pendingOperations: [] });
  localStorage.clear();
  vi.spyOn(backup, 'downloadBackup').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('SettingsBackup', () => {
  it('shows no unsynced warning on a clean queue', async () => {
    const showToast = vi.fn();
    render(<SettingsBackup language="en" showToast={showToast} />);
    expect(screen.queryByText(/not synced yet/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Create Backup' }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.any(String), 'success'));
  });

  it('warns about unsynced operations and POS sales next to the export and in the result', async () => {
    useOffline.getState().addPendingOperation('create_order', { clientId: 'c1' }, 's1');
    localStorage.setItem(
      'pos_recent_transactions',
      JSON.stringify([{ clientId: 'c1', pending: true }])
    );
    const showToast = vi.fn();
    render(<SettingsBackup language="en" showToast={showToast} />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      '1 operations are not synced yet (1 POS sales)'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Create Backup' }));
    await waitFor(() =>
      expect(showToast).toHaveBeenCalledWith(
        expect.stringContaining('Warning: 1 operations'),
        'warning'
      )
    );
    expect(backup.downloadBackup).toHaveBeenCalled(); // still exported
  });

  it('first run: says the old Electron data cannot be read and offers only the restore', () => {
    render(<SettingsBackup language="en" showToast={vi.fn()} restoreOnly />);
    expect(screen.getByText(/Coming from the old \(Electron\) version\?/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Restore from Backup' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Create Backup' })).toBeNull();
  });
});

describe('reload after a restore', () => {
  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as { electronAPI?: unknown }).electronAPI;
    vi.unstubAllGlobals();
  });

  it('waits for pending secure-storage writes before reloading', async () => {
    vi.useFakeTimers();
    let finish: (v: string) => void = () => {};
    const encrypt = vi.fn(() => new Promise<string>((r) => (finish = r)));
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      secureStorageAsync: { encrypt, decrypt: vi.fn() },
    };
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });

    createSecureStorage().setItem('woocommerce-stores', '{"restored":true}');
    reloadWhenSaved(1500);
    await vi.advanceTimersByTimeAsync(2000);
    expect(encrypt).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled(); // the write is still encrypting

    finish('cipher');
    await vi.advanceTimersByTimeAsync(0);
    expect(localStorage.getItem('woocommerce-stores')).toBe('enc:v1:cipher');
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('does not reload, and reports an error, when a secure-storage write failed', async () => {
    vi.useFakeTimers();
    (window as unknown as { electronAPI: unknown }).electronAPI = {
      secureStorageAsync: {
        encrypt: vi.fn().mockRejectedValue(new Error('keychain')),
        decrypt: vi.fn(),
      },
    };
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reload = vi.fn();
    vi.stubGlobal('location', { ...window.location, reload });
    const onFailed = vi.fn();
    createSecureStorage().setItem('woocommerce-stores', '{}');
    reloadWhenSaved(100, onFailed);
    await vi.advanceTimersByTimeAsync(500);
    expect(onFailed).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('SettingsBackup CSV sep line', () => {
  it('toggles the setting and is hidden in restore-only mode', () => {
    useAppSettings.setState({ csvExcelSepLine: true });
    const { unmount } = render(<SettingsBackup language="en" showToast={vi.fn()} />);
    const box = screen.getByRole('checkbox', { name: /sep=,/ });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(useAppSettings.getState().csvExcelSepLine).toBe(false);
    unmount();
    render(<SettingsBackup language="en" showToast={vi.fn()} restoreOnly />);
    expect(screen.queryByRole('checkbox', { name: /sep=,/ })).toBeNull();
  });
});

import { vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import SettingsBackup from '../SettingsBackup';
import useOffline from '../../../stores/offlineStore';
import * as backup from '../../../utils/backup';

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

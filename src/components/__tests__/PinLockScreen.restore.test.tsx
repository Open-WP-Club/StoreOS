import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import PinLockScreen from '../PinLockScreen';
import useAppSettings from '../../stores/appSettingsStore';
import { createBackup, readBackupFile, restoreBackup } from '../../utils/backup';

const press = (digits: string): void => {
  for (const d of digits) fireEvent.click(screen.getByRole('button', { name: d }));
};

// A 6-digit PIN must survive backup -> restore -> lock screen, with and without pinLength in the file.
async function restoreFrom(strip: boolean): Promise<void> {
  useAppSettings.setState({ pinEnabled: true });
  await useAppSettings.getState().setPinCode('246801');
  const backup = createBackup({ includeProducts: false });
  if (strip) delete backup.data.appSettings?.pinLength; // Electron 1.2.0 backups
  const file = new File([JSON.stringify(backup)], 'b.json');
  useAppSettings.setState({ pinEnabled: false, pinCode: null, pinLength: 4, isLocked: false });
  restoreBackup(await readBackupFile(file));
  useAppSettings.setState({ isLocked: true });
}

describe('PIN after restoring a backup', () => {
  it('new backup: pinLength is restored and the PIN auto-submits at 6', async () => {
    await restoreFrom(false);
    expect(useAppSettings.getState().pinLength).toBe(6);
    render(<PinLockScreen />);
    press('246801');
    await waitFor(() => expect(useAppSettings.getState().isLocked).toBe(false));
  });

  it('old backup without pinLength: no auto-submit, explicit Unlock accepts it, length is learned', async () => {
    await restoreFrom(true);
    expect(useAppSettings.getState().pinLength).toBe(0);
    render(<PinLockScreen />);
    press('2468'); // would have auto-submitted (and failed) at 4 before
    await new Promise((r) => setTimeout(r, 250));
    expect(useAppSettings.getState().failedPinAttempts).toBe(0);
    press('01');
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(useAppSettings.getState().isLocked).toBe(false));
    expect(useAppSettings.getState().pinLength).toBe(6);
  });

  it('old backup: Enter submits too, and a wrong PIN counts one attempt only', async () => {
    await restoreFrom(true);
    render(<PinLockScreen />);
    press('1111');
    fireEvent.keyDown(window, { key: 'Enter' });
    await waitFor(() => expect(useAppSettings.getState().failedPinAttempts).toBe(1));
    expect(useAppSettings.getState().isLocked).toBe(true);
  });
});

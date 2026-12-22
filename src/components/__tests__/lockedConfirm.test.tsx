import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';
import ConfirmDialog from '../ConfirmDialog';
import useAppSettings from '../../stores/appSettingsStore';

const { confirmAction } =
  await vi.importActual<typeof import('../confirmAction')>('../confirmAction');

describe('confirm dialogs while the app is locked', () => {
  beforeEach(async () => {
    useAppSettings.setState({ pinEnabled: true, isLocked: false });
    await useAppSettings.getState().setPinCode('1234');
    useAppSettings.setState({ isLocked: false });
  });

  it('Enter does not confirm while locked', () => {
    const onConfirm = vi.fn();
    render(<ConfirmDialog isOpen onConfirm={onConfirm} onCancel={vi.fn()} />);
    useAppSettings.setState({ isLocked: true });
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('locking cancels a pending confirmAction', async () => {
    const p = confirmAction({ title: 't' });
    await act(async () => {
      useAppSettings.setState({ isLocked: true });
    });
    await expect(p).resolves.toBe(false);
  });

  it('confirmAction while already locked resolves false without a dialog', async () => {
    useAppSettings.setState({ isLocked: true });
    await expect(confirmAction({ title: 't' })).resolves.toBe(false);
    expect(document.querySelector('[role=dialog]')).toBeNull();
  });
});

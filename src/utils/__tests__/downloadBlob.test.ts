import { describe, it, expect, vi, beforeEach } from 'vitest';
import { downloadBlob, SAVE_FAILED_EVENT } from '../csvExport';
import { storeCurrencySymbol } from '../currency';

describe('downloadBlob', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });

  it('clicks a temporary link and cleans up', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    downloadBlob('a,b', 'text/csv', 'f.csv');
    expect(click).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x');
    expect(document.querySelector('a[download]')).toBeNull();
  });
});

describe('downloadBlob under Wails', () => {
  afterEach(() => {
    delete window.electronAPI;
  });

  it('hands the blob to the save dialog instead of clicking a link', () => {
    const saveFile = vi.fn((_name: string, _data: Blob) => Promise.resolve());
    window.electronAPI = { saveFile } as unknown as Window['electronAPI'];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    click.mockClear();
    downloadBlob('a,b', 'text/csv', 'f.csv');
    expect(saveFile).toHaveBeenCalledWith('f.csv', expect.any(Blob));
    expect(saveFile.mock.calls[0]![1].type).toBe('text/csv');
    expect(click).not.toHaveBeenCalled();
  });

  it('reports a save that is rejected', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.electronAPI = {
      saveFile: () => Promise.reject(new Error('too large')),
    } as unknown as Window['electronAPI'];
    const failed = vi.fn();
    window.addEventListener(SAVE_FAILED_EVENT, failed, { once: true });
    downloadBlob('a', 'text/csv', 'f.csv');
    await vi.waitFor(() => expect(failed).toHaveBeenCalled());
    expect((failed.mock.calls[0]![0] as CustomEvent).detail).toBe('f.csv');
  });
});

describe('storeCurrencySymbol', () => {
  it('returns symbol or empty string', () => {
    expect(storeCurrencySymbol({ currencySymbol: '€' })).toBe('€');
    expect(storeCurrencySymbol({})).toBe('');
    expect(storeCurrencySymbol(null)).toBe('');
  });
});

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { downloadBlob } from '../csvExport';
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
});

describe('storeCurrencySymbol', () => {
  it('returns symbol or empty string', () => {
    expect(storeCurrencySymbol({ currencySymbol: '€' })).toBe('€');
    expect(storeCurrencySymbol({})).toBe('');
    expect(storeCurrencySymbol(null)).toBe('');
  });
});

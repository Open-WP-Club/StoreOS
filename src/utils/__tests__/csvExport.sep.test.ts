import { vi } from 'vitest';
import { exportToCSV } from '../csvExport';
import { parseCSV, detectDelimiter } from '../csvImport';
import useAppSettings from '../../stores/appSettingsStore';

const columns = [{ key: 'a', label: 'a' }];
let saved = '';

beforeEach(() => {
  saved = '';
  useAppSettings.setState({ csvExcelSepLine: true });
  window.electronAPI = {
    saveFile: vi.fn(async (_n: string, blob: Blob) => {
      saved = await blob.text();
    }),
  } as unknown as typeof window.electronAPI;
});
afterEach(() => {
  delete (window as { electronAPI?: unknown }).electronAPI;
});

describe('csv sep= line', () => {
  it('is written only with excelSep and the setting on', async () => {
    exportToCSV([{ a: 1 }], columns, 'x.csv', { excelSep: true });
    await vi.waitFor(() => expect(saved).toBe('sep=,\na\n1'));
    exportToCSV([{ a: 1 }], columns, 'x.csv');
    await vi.waitFor(() => expect(saved).toBe('a\n1'));
    useAppSettings.setState({ csvExcelSepLine: false });
    exportToCSV([{ a: 1 }], columns, 'x.csv', { excelSep: true });
    await vi.waitFor(() => expect(saved).toBe('a\n1'));
  });

  it('is skipped by the importers (round trip)', async () => {
    exportToCSV([{ a: 'x,y' }], columns, 'x.csv', { excelSep: true });
    await vi.waitFor(() => expect(saved).toMatch(/^sep=,/));
    expect(detectDelimiter(saved)).toBe(',');
    expect(parseCSV(saved)).toEqual([['a'], ['x,y']]);
    expect(parseCSV('\ufeffsep=,\r\na,b\r\n1,2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ]);
  });
});

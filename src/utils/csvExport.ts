import { tx } from './i18n';
import useAppSettings from '../stores/appSettingsStore';

/**
 * Utility functions for exporting data to CSV format
 */

// ============================================
// Types
// ============================================

export interface CSVColumn<T = unknown> {
  key: string;
  label?: string;
  format?: (value: unknown, item: T) => string;
}

interface ExportResult {
  success: boolean;
  message: string;
}

// ============================================
// Functions
// ============================================

/**
 * Escape CSV value (handle quotes, commas, newlines)
 */
function escapeCSVValue(value: unknown): string {
  if (value == null) {
    return '';
  }

  let stringValue = String(value);

  // Neutralize spreadsheet formulas in text cells (numbers keep their sign)
  if (
    typeof value === 'string' &&
    /^[=+\-@\t\r]/.test(stringValue) &&
    !/^-\d+(\.\d+)?$/.test(stringValue)
  ) {
    stringValue = `'${stringValue}`;
  }

  // If value contains comma, quote, or newline, wrap in quotes and escape quotes
  // `;` and tab are quoted too: lossless hardening for semicolon-locale spreadsheets
  if (/[",;\t\r\n]/.test(stringValue)) {
    return `"${stringValue.replace(/"/g, '""')}"`;
  }

  return stringValue;
}

/**
 * Convert array of objects to CSV string
 */
export function convertToCSV<T extends object>(data: T[], columns: CSVColumn<T>[]): string {
  if (!data || data.length === 0) {
    return '';
  }

  // Create header row
  const headers = columns.map((col) => col.label || col.key);
  const headerRow = headers.map(escapeCSVValue).join(',');

  // Create data rows
  const dataRows = data.map((item) => {
    return columns
      .map((col) => {
        let value: unknown = col.key
          .split('.')
          .reduce(
            (obj: Record<string, unknown> | undefined, key: string) =>
              obj?.[key] as Record<string, unknown> | undefined,
            item as unknown as Record<string, unknown>
          );

        // Handle special formatting
        if (col.format && typeof col.format === 'function') {
          value = col.format(value, item);
        }

        return escapeCSVValue(value);
      })
      .join(',');
  });

  return [headerRow, ...dataRows].join('\n');
}

/** Window event (detail: filename) for a download that could not be saved; App shows it. */
export const SAVE_FAILED_EVENT = 'storeos:save-failed';

/**
 * Trigger a download for in-memory content (a native "Save as" dialog under Wails).
 */
export function downloadBlob(content: BlobPart, mime: string, filename: string): void {
  const blob = new Blob([content], { type: mime });
  if (window.electronAPI?.saveFile) {
    window.electronAPI.saveFile(filename, blob).catch((e) => {
      // eslint-disable-next-line no-console
      console.error('Save failed', e);
      window.dispatchEvent(new CustomEvent(SAVE_FAILED_EVENT, { detail: filename }));
    });
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(link.href);
}

/**
 * Download CSV file
 */
export function downloadCSV(csvContent: string, filename: string): void {
  downloadBlob(csvContent, 'text/csv;charset=utf-8;', filename);
}

/**
 * Export data to CSV file. `excelSep: true` (UI downloads) prepends `sep=,` when the app setting
 * `csvExcelSepLine` is on, so Excel in semicolon locales splits on commas. Our importers skip that line.
 */
export function exportToCSV<T extends object>(
  data: T[],
  columns: CSVColumn<T>[],
  filename?: string,
  options?: { excelSep?: boolean }
): ExportResult {
  const body = convertToCSV(data, columns);
  const csvContent =
    body && options?.excelSep && useAppSettings.getState().csvExcelSepLine
      ? `sep=,\n${body}`
      : body;

  if (!csvContent) {
    return { success: false, message: tx('settings.noDataToExport') };
  }

  try {
    const timestamp = new Date().toISOString().split('T')[0];
    const finalFilename = filename || `export-${timestamp}.csv`;

    downloadCSV(csvContent, finalFilename);
    return { success: true, message: tx('settings.csvExportedSuccessfully') };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : tx('orders.unknownError');
    return { success: false, message: tx('settings.exportFailed', errorMessage) };
  }
}

import { getAppLocale } from '../utils/dateTime';
import { useEffect } from 'react';
import { useCache, useStoreConfig } from '../stores';
import useScheduledReports from '../stores/scheduledReportsStore';
import { convertToCSV, type CSVColumn } from '../utils/csvExport';
import { exportReportToPDF, type PDFColumn } from '../utils/pdfExport';
import { isDue, lastSlot, reportPeriod } from '../utils/reportSchedule';
import { orderReportRows, posReportRows, type ReportRow } from '../utils/reportRows';
import type { RecentTransaction } from '../hooks/usePOSDailyReport';
import { tx } from '../utils/i18n';

const CHECK_MS = 60_000;
const POS_KEY = 'pos_recent_transactions'; // same storage usePOSDailyReport reads
function collectRows(type: string, start: number, end: number): ReportRow[] {
  if (type === 'pos-daily') {
    let txs: RecentTransaction[] = [];
    try {
      txs = JSON.parse(localStorage.getItem(POS_KEY) ?? '[]');
    } catch {
      // corrupt history: report is simply empty
    }
    const storeId = useStoreConfig.getState().currentStoreId;
    return posReportRows(
      txs.filter((t) => !t.storeId || t.storeId === storeId),
      start,
      end
    );
  }
  return orderReportRows(useCache.getState().cache.orders?.data ?? [], start, end);
}

const COLUMNS: PDFColumn<ReportRow>[] = [
  {
    key: 'ref',
    get label() {
      return tx('settings.order');
    },
  },
  {
    key: 'time',
    get label() {
      return tx('settings.time');
    },
  },
  {
    key: 'detail',
    get label() {
      return tx('settings.statusPayment');
    },
  },
  {
    key: 'total',
    get label() {
      return tx('pos.total');
    },
  },
];

async function runOnce(now: Date): Promise<void> {
  const cfg = useScheduledReports.getState();
  const api = window.electronAPI;
  if (!cfg.enabled || !api?.reports) return;
  if (!isDue(now, cfg, cfg.lastRun)) return;

  // Mark first: a slow or failing run must not retrigger every minute / twice for one period.
  const slot = lastSlot(now, cfg);
  useScheduledReports.setState({ lastRun: now.getTime() });

  const { start, end } = reportPeriod(slot, cfg);
  const rows = collectRows(cfg.reportType, start, end);
  const storeName = useStoreConfig.getState().getCurrentStore()?.name || 'store';
  const day = slot.toISOString().slice(0, 10);
  const name = `${cfg.reportType}-${storeName.replace(/[^\w]+/g, '_')}-${day}.${cfg.format}`;
  const title = cfg.reportType === 'pos-daily' ? 'POS daily report' : tx('rest.salesSummary');

  let data: string | Uint8Array;
  if (cfg.format === 'csv') {
    data =
      convertToCSV(rows, COLUMNS as CSVColumn<ReportRow>[]) ||
      COLUMNS.map((c) => c.label).join(',');
  } else {
    const revenue = rows.reduce((s, r) => s + r.total, 0);
    const bytes = await exportReportToPDF(
      rows,
      COLUMNS,
      [
        { label: tx('pos.orders2'), value: String(rows.length) },
        { label: tx('analytics.revenue'), value: revenue.toFixed(2) },
      ],
      {
        title,
        storeName,
        timeRange: `${new Date(start).toLocaleString(getAppLocale())} - ${new Date(end).toLocaleString(getAppLocale())}`,
        returnBytes: true,
      }
    );
    if (!bytes) return;
    data = new Uint8Array(bytes);
  }

  const res = await api.reports.save(name, data);
  if (cfg.notify) {
    api.showNotification({
      title,
      body: res.success
        ? tx('settings.saved', name)
        : tx('settings.reportFailed', res.error ?? 'unknown error'),
    });
  }
}

/** Headless: runs due scheduled reports while the app is open (and one catch-up on startup). */
function ScheduledReportRunner(): null {
  useEffect(() => {
    const tick = (): void => {
      runOnce(new Date()).catch((e) => {
        // eslint-disable-next-line no-console
        console.error('Scheduled report failed', e);
      });
    };
    tick();
    const id = setInterval(tick, CHECK_MS);
    return () => clearInterval(id);
  }, []);
  return null;
}

export default ScheduledReportRunner;

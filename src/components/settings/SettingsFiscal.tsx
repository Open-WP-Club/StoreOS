import { memo, useState } from 'react';
import { confirmAction } from '../confirmAction';
import { Receipt } from 'lucide-react';
import useAppSettings from '../../stores/appSettingsStore';
import {
  fiscalReport,
  loadPending,
  dismissPending,
  confirmNotPrinted,
  retryPending,
  type FiscalConfig,
} from '../../utils/fiscal';
import { tx } from '../../utils/i18n';

const input = 'input';
const btn = 'btn btn-secondary';

const SettingsFiscal = memo(function SettingsFiscal() {
  const fiscal = useAppSettings((s) => s.fiscal);
  const setFiscal = useAppSettings((s) => s.setFiscal);
  const [pending, setPending] = useState(loadPending);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const cfg: FiscalConfig = {
    port: fiscal.port,
    baud: fiscal.baud,
    operator: fiscal.operator,
    password: fiscal.password,
  };

  const run = async (fn: () => Promise<string>): Promise<void> => {
    setBusy(true);
    try {
      setMsg(await fn());
    } finally {
      setPending(loadPending());
      setBusy(false);
    }
  };
  const report = (kind: 'X' | 'Z') => (): Promise<void> =>
    run(async () => {
      const r = await fiscalReport(kind, cfg);
      return r.success ? tx('rest.reportDone', kind) : tx('rest.error', r.error);
    });

  return (
    <section className="bg-white dark:bg-gray-800 rounded-xl p-6 border border-gray-200 dark:border-gray-700">
      <div className="flex items-center gap-3 mb-4">
        <Receipt className="w-5 h-5 text-gray-500" />
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
          {tx('settings.fiscalPrinterNraBulgaria')}
        </h2>
      </div>
      <div className="space-y-3 text-sm text-gray-700 dark:text-gray-300">
        <label className="flex items-center gap-3">
          <input
            type="checkbox"
            checked={fiscal.enabled}
            onChange={(e) => setFiscal({ enabled: e.target.checked })}
          />
          {tx('settings.issueAFiscalReceiptFor')}
        </label>
        <div className="flex flex-wrap gap-3 items-center">
          <input
            aria-label={tx('settings.port')}
            className={`${input} w-48`}
            placeholder={tx('settings.devTtyusb0OrCom3')}
            value={fiscal.port}
            onChange={(e) => setFiscal({ port: e.target.value.trim() })}
          />
          <select
            aria-label={tx('settings.baudRate')}
            className={input}
            value={fiscal.baud}
            onChange={(e) => setFiscal({ baud: Number(e.target.value) })}
          >
            {[9600, 19200, 38400, 57600, 115200].map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <input
            aria-label={tx('settings.operator')}
            className={`${input} w-20`}
            placeholder={tx('settings.operator')}
            value={fiscal.operator}
            onChange={(e) => setFiscal({ operator: e.target.value.replace(/\D/g, '') })}
          />
          <input
            aria-label={tx('settings.operatorPassword')}
            type="password"
            className={`${input} w-28`}
            placeholder={tx('settings.password')}
            value={fiscal.password}
            onChange={(e) => setFiscal({ password: e.target.value.replace(/\D/g, '') })}
          />
        </div>
        <label className="flex items-center gap-3">
          <input
            aria-label={tx('settings.vatGroups')}
            className={`${input} w-48`}
            value={fiscal.vatMap}
            onChange={(e) => setFiscal({ vatMap: e.target.value })}
          />
          {tx('settings.vatGroupsRateLetterE')}
        </label>
        <div className="flex gap-2">
          <button className={btn} disabled={busy || !fiscal.port} onClick={report('X')}>
            {tx('settings.xReport')}
          </button>
          <button
            className={btn}
            disabled={busy || !fiscal.port}
            onClick={async () => {
              const ok = await confirmAction({
                title: tx('common.confirmTitle'),
                message: tx('settings.theZReportClosesThe'),
                confirmLabel: tx('common.confirm2'),
                cancelLabel: tx('common.cancel'),
                variant: 'warning',
              });
              if (ok) void report('Z')();
            }}
          >
            {tx('settings.zReport')}
          </button>
        </div>
        {msg && <p>{msg}</p>}
        {pending.length > 0 && (
          <div className="border border-amber-300 dark:border-amber-600 rounded-lg p-3 space-y-2">
            <p className="font-medium">
              {tx('settings.fiscalReceiptsNotIssuedThe', pending.length)}
            </p>
            {pending.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-48">
                  {tx('settings.items', p.sale.lines.length, p.error)}
                  {p.ambiguous && tx('settings.unclearWhetherItPrintedCheck')}
                </span>
                {p.ambiguous && (
                  <button
                    className={btn}
                    onClick={async () => {
                      const ok = await confirmAction({
                        title: tx('common.confirmTitle'),
                        message: tx('settings.iCheckedTheDeviceThe'),
                        confirmLabel: tx('common.confirm2'),
                        cancelLabel: tx('common.cancel'),
                        variant: 'warning',
                      });
                      if (ok) {
                        confirmNotPrinted(p.id);
                        setPending(loadPending());
                      }
                    }}
                  >
                    {tx('settings.checkedNotPrinted')}
                  </button>
                )}
                <button
                  className={btn}
                  onClick={() => {
                    dismissPending(p.id);
                    setPending(loadPending());
                  }}
                >
                  {tx('settings.remove')}
                </button>
              </div>
            ))}
            <button
              className={btn}
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  const r = await retryPending(cfg);
                  return tx('rest.issuedRemaining', r.done, r.left);
                })
              }
            >
              {tx('settings.tryAgain')}
            </button>
          </div>
        )}
        <p className="text-xs text-gray-500 dark:text-gray-400">
          {tx('settings.notTestedWithAReal')}
        </p>
      </div>
    </section>
  );
});

export default SettingsFiscal;

import { memo } from 'react';
import { ScanBarcode } from 'lucide-react';
import NumberInput from '../NumberInput';
import useAppSettings from '../../stores/appSettingsStore';
import { tx } from '../../utils/i18n';

/** POS barcode scanner: on/off and the burst gap that tells a scanner from typing. */
const SettingsScanner = memo(function SettingsScanner() {
  const enabled = useAppSettings((s) => s.scannerEnabled);
  const setEnabled = useAppSettings((s) => s.setScannerEnabled);
  const gap = useAppSettings((s) => s.scannerMaxGapMs);
  const setGap = useAppSettings((s) => s.setScannerMaxGapMs);
  return (
    <section className="card p-6">
      <div className="flex items-center gap-3 mb-4">
        <ScanBarcode className="w-5 h-5 text-gray-500 dark:text-gray-400" aria-hidden="true" />
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
          {tx('pos.scannerEnabled')}
        </h2>
      </div>
      <div className="space-y-3 text-sm text-gray-700 dark:text-gray-300">
        <label className="flex items-center gap-3">
          <input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          {tx('pos.scannerUse')}
        </label>
        <label className="flex items-center gap-3">
          <NumberInput
            min={20}
            max={200}
            fallback={50}
            value={gap}
            onValueChange={setGap}
            disabled={!enabled}
            className="input w-20 text-center"
          />
          {tx('pos.scannerGap')}
        </label>
        <p className="text-xs text-gray-500 dark:text-gray-400">{tx('pos.scannerHint')}</p>
      </div>
    </section>
  );
});

export default SettingsScanner;

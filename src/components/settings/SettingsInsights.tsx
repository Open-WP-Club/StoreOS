import { memo } from 'react';
import { Lightbulb } from 'lucide-react';
import NumberInput from '../NumberInput';
import useAppSettings from '../../stores/appSettingsStore';
import { DEFAULT_INSIGHT_THRESHOLDS, type InsightThresholds } from '../../utils/insights';
import { tx } from '../../utils/i18n';

const FIELDS: Array<[keyof InsightThresholds, string, number, number]> = [
  ['stagnantDays', 'analytics.insightStagnantDays', 7, 365],
  ['pendingHours', 'analytics.insightPendingHours', 1, 720],
  ['refundMinOrders', 'analytics.insightRefundMinOrders', 1, 100],
  ['refundRatePct', 'analytics.insightRefundRatePct', 1, 100],
];

const SettingsInsights = memo(function SettingsInsights() {
  const th = useAppSettings((s) => s.insightThresholds);
  const set = useAppSettings((s) => s.setInsightThresholds);
  return (
    <div className="card p-6">
      <div className="flex items-center gap-3 mb-4">
        <Lightbulb className="w-5 h-5 text-blue-600 dark:text-blue-400" />
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
          {tx('analytics.insightSettingsTitle')}
        </h2>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {FIELDS.map(([key, label, min, max]) => (
          <div key={key}>
            <label
              htmlFor={`ins-${key}`}
              className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
            >
              {tx(label as never)}
            </label>
            <NumberInput
              id={`ins-${key}`}
              className="input"
              value={th[key]}
              min={min}
              max={max}
              fallback={DEFAULT_INSIGHT_THRESHOLDS[key]}
              onValueChange={(n) => set({ [key]: n })}
            />
          </div>
        ))}
      </div>
    </div>
  );
});

export default SettingsInsights;

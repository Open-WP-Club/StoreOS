import React, { type ChangeEvent } from 'react';
import { Calendar } from 'lucide-react';
import { TIME_RANGES } from '../../constants/timeRanges';
import { tx } from '../../utils/i18n';

interface TimeRangeSelectProps {
  value: number;
  onChange: (e: ChangeEvent<HTMLSelectElement>) => void;
}

function TimeRangeSelect({ value, onChange }: TimeRangeSelectProps): React.ReactElement {
  return (
    <>
      <label
        htmlFor="time-range-select"
        className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-300"
      >
        <Calendar className="w-4 h-4" />
        <span>{tx('common.timeRange')}</span>
      </label>
      <select id="time-range-select" value={value} onChange={onChange} className="input">
        {TIME_RANGES.map((range) => (
          <option key={range.value} value={range.value}>
            {range.label}
          </option>
        ))}
      </select>
    </>
  );
}

export default TimeRangeSelect;

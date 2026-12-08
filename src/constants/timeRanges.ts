import { tx } from '../utils/i18n';
interface TimeRange {
  value: number;
  label: string;
  days: number;
}

export const TIME_RANGES: TimeRange[] = [
  {
    value: 7,
    get label() {
      return tx('common.7Days');
    },
    days: 7,
  },
  {
    value: 14,
    get label() {
      return tx('common.14Days');
    },
    days: 14,
  },
  {
    value: 30,
    get label() {
      return tx('common.1Month');
    },
    days: 30,
  },
  {
    value: 90,
    get label() {
      return tx('common.3Months');
    },
    days: 90,
  },
  {
    value: 180,
    get label() {
      return tx('common.6Months');
    },
    days: 180,
  },
  {
    value: 365,
    get label() {
      return tx('common.12Months');
    },
    days: 365,
  },
];

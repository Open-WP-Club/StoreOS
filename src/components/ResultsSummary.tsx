import type { ReactElement } from 'react';
import { tx } from '../utils/i18n';

const NUM = 'font-semibold text-gray-900 dark:text-white';

/** "Showing 6 of 6 customers". The spaces are explicit: JSX drops the newline between text and a tag. */
export default function ResultsSummary({
  shown,
  total,
  noun,
  className = '',
}: {
  shown: number;
  total: number;
  noun: string;
  className?: string;
}): ReactElement {
  return (
    <div className={`text-sm text-gray-600 dark:text-gray-400 ${className}`}>
      {tx('orders.showing')} <span className={NUM}>{shown}</span> {tx('products.of')}{' '}
      <span className={NUM}>{total}</span> {noun.trim()}
    </div>
  );
}

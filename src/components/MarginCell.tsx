import { productMargin } from '../utils/costPrice';
import type { Product } from '../types';

function MarginCell({
  product,
  className,
}: {
  product: Product;
  className: string;
}): React.ReactElement {
  const margin = productMargin(product);
  return (
    <td
      className={`${className} whitespace-nowrap text-sm ${
        margin !== null && margin < 0
          ? 'text-red-600 dark:text-red-400'
          : 'text-gray-900 dark:text-white'
      }`}
    >
      {margin === null ? '—' : `${margin.toFixed(1)}%`}
    </td>
  );
}

export default MarginCell;

function MarginCell({
  margin,
  className,
}: {
  margin: number | null;
  className: string;
}): React.ReactElement {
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

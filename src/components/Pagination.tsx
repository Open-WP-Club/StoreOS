import React from 'react';
import { tx } from '../utils/i18n';

interface PaginationProps {
  currentPage: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
}

type PageNumber = number | 'start-ellipsis' | 'end-ellipsis';

/**
 * Accessible Pagination Component
 *
 * Features:
 * - Full ARIA support for screen readers
 * - Keyboard navigation
 * - Page size selector
 * - Responsive design with dark mode
 */
const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalItems,
  pageSize,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100, 200],
}) => {
  const totalPages = Math.ceil(totalItems / pageSize);
  const startItem = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endItem = Math.min(currentPage * pageSize, totalItems);

  const getPageNumbers = (): PageNumber[] => {
    const pages: PageNumber[] = [];
    const maxPagesToShow = 5;

    if (totalPages <= maxPagesToShow) {
      for (let i = 1; i <= totalPages; i++) {
        pages.push(i);
      }
    } else {
      pages.push(1);

      let startPage = Math.max(2, currentPage - 1);
      let endPage = Math.min(totalPages - 1, currentPage + 1);

      if (currentPage <= 3) {
        endPage = Math.min(4, totalPages - 1);
      }

      if (currentPage >= totalPages - 2) {
        startPage = Math.max(2, totalPages - 3);
      }

      if (startPage > 2) {
        pages.push('start-ellipsis');
      }

      for (let i = startPage; i <= endPage; i++) {
        pages.push(i);
      }

      if (endPage < totalPages - 1) {
        pages.push('end-ellipsis');
      }

      pages.push(totalPages);
    }

    return pages;
  };

  if (totalPages <= 1 && totalItems <= pageSize) {
    return (
      <div className="mt-6 flex items-center justify-center border-t border-gray-200 dark:border-gray-700 pt-4 px-4">
        <div className="text-sm text-gray-700 dark:text-gray-300">
          {tx('common.showing')}
          <span className="font-medium">{startItem}</span>
          {tx('common.to')}
          <span className="font-medium">{endItem}</span>
          {tx('common.of')}
          <span className="font-medium">{totalItems}</span>
          {tx('common.results')}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-gray-200 dark:border-gray-700 pt-4">
      <div className="flex items-center gap-4">
        <div
          className="text-sm text-gray-700 dark:text-gray-300"
          aria-live="polite"
          aria-atomic="true"
        >
          {tx('common.showing')}
          <span className="font-medium">{startItem}</span>
          {tx('common.to')}
          <span className="font-medium">{endItem}</span>
          {tx('common.of')}
          <span className="font-medium">{totalItems}</span>
          {tx('common.results')}
        </div>

        <div className="flex items-center gap-2">
          <label
            htmlFor="pagination-page-size"
            className="text-sm text-gray-700 dark:text-gray-300"
          >
            {tx('common.perPage')}
          </label>
          <select
            id="pagination-page-size"
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="input input-sm"
          >
            {pageSizeOptions.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </div>
      </div>

      <nav
        className="flex items-center gap-1"
        aria-label={tx('common.paginationNavigation')}
        role="navigation"
      >
        <button
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage === 1}
          aria-label={tx('common.goToPreviousPage')}
          className={`px-3 py-1 rounded-lg text-sm font-medium transition-colors ${
            currentPage === 1
              ? 'text-gray-500 dark:text-gray-600 cursor-not-allowed'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
          }`}
        >
          {tx('common.previous')}
        </button>

        <div className="flex items-center gap-1" role="list">
          {getPageNumbers().map((page) => {
            if (page === 'start-ellipsis' || page === 'end-ellipsis') {
              return (
                <span
                  key={page}
                  className="px-3 py-1 text-gray-500 dark:text-gray-400"
                  aria-hidden="true"
                >
                  {tx('common.text2')}
                </span>
              );
            }

            const isCurrentPage = currentPage === page;

            return (
              <button
                key={page}
                onClick={() => onPageChange(page)}
                aria-label={tx('common.goToPage', page)}
                aria-current={isCurrentPage ? 'page' : undefined}
                className={`min-w-[2.25rem] px-3 py-1 rounded-lg text-sm font-medium transition-colors ${
                  isCurrentPage
                    ? 'bg-blue-600 text-white'
                    : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                {page}
              </button>
            );
          })}
        </div>

        <button
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage === totalPages}
          aria-label={tx('common.goToNextPage')}
          className={`px-3 py-1 rounded-lg text-sm font-medium transition-colors ${
            currentPage === totalPages
              ? 'text-gray-500 dark:text-gray-600 cursor-not-allowed'
              : 'text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700'
          }`}
        >
          {tx('common.next')}
        </button>
      </nav>
    </div>
  );
};

export default Pagination;

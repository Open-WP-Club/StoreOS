import React from 'react';
import Modal from './Modal';
import { X, ChevronLeft, AlertTriangle } from 'lucide-react';
import { tx } from '../utils/i18n';

interface PreviewRow {
  id: number;
  name: string;
  oldRegularPrice: string;
  newRegularPrice: string | null;
  oldSalePrice: string;
  newSalePrice: string | null;
}

interface BulkEditPreviewProps {
  rows: PreviewRow[];
  effectiveProductsCount: number;
  changeSalePrice: boolean;
  saleDateFrom: string;
  saleDateTo: string;
  changePrice: boolean;
  isSaving: boolean;
  onClose: () => void;
  onBack: () => void;
  onSave: () => void;
}

const BulkEditPreview: React.FC<BulkEditPreviewProps> = ({
  rows,
  effectiveProductsCount,
  changeSalePrice,
  saleDateFrom,
  saleDateTo,
  changePrice,
  isSaving,
  onClose,
  onBack,
  onSave,
}) => {
  const priceChanges = rows.filter((r) => r.newRegularPrice !== null || r.newSalePrice !== null);

  return (
    <Modal
      onClose={onClose}
      className="modal-panel mx-4 w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col"
    >
      <div className="flex items-center justify-between p-6 border-b border-gray-200 dark:border-gray-700">
        <h2 className="modal-title">
          {tx('products.previewChangesProducts', effectiveProductsCount)}
        </h2>
        <button onClick={onClose} className="btn-icon" aria-label={tx('products.closeModal')}>
          <X className="w-6 h-6" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {/* Warning if no price changes visible */}
        {priceChanges.length === 0 && (
          <div className="flex items-start gap-2 bg-yellow-50 dark:bg-yellow-900/30 border border-yellow-200 dark:border-yellow-700 rounded-lg p-4 mb-4">
            <AlertTriangle className="w-4 h-4 text-yellow-600 mt-0.5 shrink-0" />
            <p className="text-sm text-yellow-800 dark:text-yellow-300">
              {tx('products.noPriceChangesSelectedOther')}
            </p>
          </div>
        )}

        {/* Sale date range summary */}
        {changeSalePrice && (saleDateFrom || saleDateTo) && (
          <div className="bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800 rounded-lg p-3 mb-4 text-sm text-blue-900 dark:text-blue-300">
            {tx('products.salePeriod')}
            <strong>{saleDateFrom || '—'}</strong>
            {' → '}
            <strong>{saleDateTo || '—'}</strong>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 dark:border-gray-700 text-left text-gray-500 dark:text-gray-400">
                <th scope="col" className="pb-2 font-medium">
                  {tx('orders.product')}
                </th>
                {changePrice && (
                  <>
                    <th scope="col" className="pb-2 font-medium px-3">
                      {tx('products.regularPrice')}
                    </th>
                    <th scope="col" className="pb-2 font-medium px-3">
                      {tx('products.new')}
                    </th>
                  </>
                )}
                {changeSalePrice && (
                  <>
                    <th scope="col" className="pb-2 font-medium px-3">
                      {tx('products.salePrice')}
                    </th>
                    <th scope="col" className="pb-2 font-medium px-3">
                      {tx('products.new')}
                    </th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b border-gray-100 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50"
                >
                  <td className="py-2 text-gray-900 dark:text-white font-medium truncate max-w-[200px]">
                    {row.name}
                  </td>
                  {changePrice && (
                    <>
                      <td className="py-2 px-3 text-gray-500 dark:text-gray-400">
                        {row.oldRegularPrice}
                      </td>
                      <td className="py-2 px-3 font-semibold text-green-700 dark:text-green-400">
                        {row.newRegularPrice ?? '—'}
                      </td>
                    </>
                  )}
                  {changeSalePrice && (
                    <>
                      <td className="py-2 px-3 text-gray-500 dark:text-gray-400">
                        {row.oldSalePrice}
                      </td>
                      <td className="py-2 px-3 font-semibold text-green-700 dark:text-green-400">
                        {row.newSalePrice ?? '—'}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="flex items-center justify-between gap-3 p-6 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
        <button onClick={onBack} className="btn btn-secondary">
          <ChevronLeft className="w-4 h-4" />
          {tx('products.back')}
        </button>
        <button
          onClick={onSave}
          disabled={isSaving || effectiveProductsCount === 0}
          className="btn btn-primary"
        >
          {isSaving
            ? tx('products.saving')
            : tx('products.confirmUpdateProducts', effectiveProductsCount)}
        </button>
      </div>
    </Modal>
  );
};

export default BulkEditPreview;

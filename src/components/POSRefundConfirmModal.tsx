import { ReactElement } from 'react';
import { RotateCcw, Loader2 } from 'lucide-react';
import { formatPrice } from '../utils/currency';
import type { RecentTransaction } from '../hooks/usePOSDailyReport';
import { remainingSale } from '../utils/posReturn';
import Modal from './Modal';
import { tx } from '../utils/i18n';

interface POSRefundConfirmModalProps {
  transaction: RecentTransaction;
  processing: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/**
 * Refund confirmation modal for the POS daily report / recent transactions flow.
 */
export function POSRefundConfirmModal({
  transaction,
  processing,
  onCancel,
  onConfirm,
}: POSRefundConfirmModalProps): ReactElement {
  return (
    <Modal
      onClose={onCancel}
      closeOnEscape={!processing}
      closeOnBackdrop={!processing}
      className="modal-panel w-full max-w-sm p-6"
    >
      <div className="text-center">
        <div className="w-12 h-12 mx-auto mb-4 bg-red-100 dark:bg-red-900/30 rounded-full flex items-center justify-center">
          <RotateCcw className="w-6 h-6 text-red-600" />
        </div>
        <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
          {tx('pos.refundOrder')}
        </h3>
        <p className="text-gray-600 dark:text-gray-400 mb-4">
          {tx('pos.areYouSureYouWant', transaction.id)}
          <span className="font-semibold text-gray-900 dark:text-white">
            {formatPrice(remainingSale(transaction).total)}
          </span>
          ?
        </p>
        <div className="flex gap-3">
          <button
            onClick={onCancel}
            disabled={processing}
            className="btn btn-secondary text-base flex-1 py-3"
          >
            {tx('pos.cancel')}
          </button>
          <button
            onClick={onConfirm}
            disabled={processing}
            className="btn btn-danger flex-1 py-3 text-base font-semibold"
          >
            {processing ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <RotateCcw className="w-5 h-5" />
            )}
            {tx('pos.refund')}
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default POSRefundConfirmModal;

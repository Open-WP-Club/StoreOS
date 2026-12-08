import { useState, ReactElement } from 'react';
import {
  CheckSquare,
  X,
  RefreshCw,
  Download,
  Trash2,
  Printer,
  ChevronDown,
  Loader2,
  AlertTriangle,
  Truck,
} from 'lucide-react';
import Modal from './Modal';
import useAppSettings from '../stores/appSettingsStore';
import type { Order, OrderStatus } from '../types';
import { tx, statusLabel } from '../utils/i18n';

interface BulkActionsBarProps {
  selectedCount: number;
  selectedOrders: Order[];
  onStatusChange: (status: OrderStatus) => Promise<void>;
  onExport: () => void;
  onDelete?: () => Promise<void>;
  onPrintLabels?: () => void;
  /** Mark selected as shipped (completed); noteText is an optional customer note. */
  onMarkShipped?: (noteText: string | null) => Promise<void>;
  onClearSelection: () => void;
  isProcessing?: boolean;
}

const ORDER_STATUSES: Array<{ value: OrderStatus; label: string; color: string }> = [
  {
    value: 'pending',
    get label() {
      return tx('orders.pendingPayment');
    },
    color: 'bg-gray-100 text-gray-800 dark:bg-gray-900/40 dark:text-gray-300',
  },
  {
    value: 'processing',
    get label() {
      return statusLabel('processing');
    },
    color: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  },
  {
    value: 'on-hold',
    get label() {
      return tx('orders.onHold');
    },
    color: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300',
  },
  {
    value: 'completed',
    get label() {
      return statusLabel('completed');
    },
    color: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  },
  {
    value: 'cancelled',
    get label() {
      return tx('orders.cancelled');
    },
    color: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  },
  {
    value: 'refunded',
    get label() {
      return tx('orders.refunded');
    },
    color: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
  },
  {
    value: 'failed',
    get label() {
      return tx('orders.failed');
    },
    color: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  },
];

export default function BulkActionsBar({
  selectedCount,
  selectedOrders,
  onStatusChange,
  onExport,
  onDelete,
  onPrintLabels,
  onMarkShipped,
  onClearSelection,
  isProcessing = false,
}: BulkActionsBarProps): ReactElement {
  const [selectedStatus, setSelectedStatus] = useState<OrderStatus>('processing');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showStatusDropdown, setShowStatusDropdown] = useState(false);
  const [showShipModal, setShowShipModal] = useState(false);
  const [shipTemplate, setShipTemplate] = useState('');
  const noteTemplates = useAppSettings((s) => s.noteTemplates);

  // Calculate totals for selected orders
  const totalValue = selectedOrders.reduce((sum, order) => sum + parseFloat(order.total || '0'), 0);

  // Get currency symbol from first order
  const currencySymbol = selectedOrders[0]?.currency_symbol || '';

  const handleStatusChange = async (): Promise<void> => {
    setShowStatusDropdown(false);
    await onStatusChange(selectedStatus);
  };

  const handleDelete = async (): Promise<void> => {
    setShowDeleteConfirm(false);
    if (onDelete) {
      await onDelete();
    }
  };

  return (
    <div className="sticky top-0 z-10 bg-blue-600 dark:bg-blue-800 rounded-xl p-3 mb-4 animate-in slide-in-from-top duration-200">
      <div className="flex items-center justify-between">
        {/* Left: Selection info */}
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 text-white">
            <CheckSquare className="w-5 h-5" />
            <span className="font-semibold text-lg">
              {selectedCount} {selectedCount === 1 ? tx('orders.order') : tx('orders.orders2')}
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-3 text-blue-100 text-sm">
            <span className="px-2 py-1 bg-white/20 rounded-lg">
              {tx('orders.total2', totalValue.toFixed(2), currencySymbol)}
            </span>
          </div>
        </div>

        {/* Right: Actions */}
        <div className="flex items-center gap-2">
          {/* Status Change Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowStatusDropdown(!showStatusDropdown)}
              disabled={isProcessing}
              className="btn bg-white/20 text-white hover:bg-white/30"
            >
              <RefreshCw className={`w-4 h-4 ${isProcessing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">{tx('orders.changeStatus')}</span>
              <ChevronDown className="w-4 h-4" />
            </button>

            {showStatusDropdown && (
              <div className="absolute right-0 mt-2 w-56 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-gray-200 dark:border-gray-700 py-2 z-20">
                <div className="px-3 py-2 text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">
                  {tx('orders.chooseANewStatus')}
                </div>
                {ORDER_STATUSES.map((status) => (
                  <button
                    key={status.value}
                    onClick={() => {
                      setSelectedStatus(status.value);
                    }}
                    className={`w-full px-3 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-gray-700 flex items-center justify-between ${
                      selectedStatus === status.value ? 'bg-gray-100 dark:bg-gray-700' : ''
                    }`}
                  >
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${status.color}`}
                    >
                      {status.label}
                    </span>
                    {selectedStatus === status.value && (
                      <span className="text-blue-600 dark:text-blue-400">✓</span>
                    )}
                  </button>
                ))}
                <div className="border-t border-gray-200 dark:border-gray-700 mt-2 pt-2 px-3">
                  <button
                    onClick={handleStatusChange}
                    disabled={isProcessing}
                    className="btn btn-primary w-full justify-center"
                  >
                    {isProcessing ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <RefreshCw className="w-4 h-4" />
                    )}
                    {tx('orders.apply')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Export Button */}
          <button
            onClick={onExport}
            disabled={isProcessing}
            className="btn bg-white/20 text-white hover:bg-white/30"
            title={tx('orders.exportCsv')}
          >
            <Download className="w-4 h-4" />
            <span className="hidden sm:inline">{tx('orders.export')}</span>
          </button>

          {onMarkShipped && (
            <button
              onClick={() => setShowShipModal(true)}
              disabled={isProcessing}
              className="btn bg-white/20 text-white hover:bg-white/30"
              title={tx('orders.markAsShipped')}
            >
              <Truck className="w-4 h-4" />
              <span className="hidden sm:inline">{tx('orders.shipped')}</span>
            </button>
          )}

          {/* Print Labels Button (if available) */}
          {onPrintLabels && (
            <button
              onClick={onPrintLabels}
              disabled={isProcessing}
              className="btn bg-white/20 text-white hover:bg-white/30"
              title={tx('orders.printLabels')}
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">{tx('orders.print')}</span>
            </button>
          )}

          {/* Delete Button (if available) */}
          {onDelete && (
            <div className="relative">
              <button
                onClick={() => setShowDeleteConfirm(true)}
                disabled={isProcessing}
                className="btn bg-red-500 text-white hover:bg-red-400"
                title={tx('orders.deleteSelected')}
              >
                <Trash2 className="w-4 h-4" />
              </button>

              {/* Delete Confirmation Popup */}
              {showDeleteConfirm && (
                <div className="absolute right-0 mt-2 w-72 bg-white dark:bg-gray-800 rounded-lg shadow-xl border border-red-200 dark:border-red-800 p-4 z-20">
                  <div className="flex items-start gap-3">
                    <AlertTriangle className="w-6 h-6 text-red-500 flex-shrink-0" />
                    <div>
                      <h4 className="font-medium text-gray-900 dark:text-white">
                        {tx('orders.deleteOrders', selectedCount)}
                      </h4>
                      <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                        {tx('orders.thisActionCannotBeUndone')}
                      </p>
                    </div>
                  </div>
                  <div className="flex gap-2 mt-4">
                    <button
                      onClick={() => setShowDeleteConfirm(false)}
                      className="btn btn-secondary flex-1"
                    >
                      {tx('orders.cancel')}
                    </button>
                    <button
                      onClick={handleDelete}
                      disabled={isProcessing}
                      className="btn btn-danger flex-1 justify-center"
                    >
                      {isProcessing ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Trash2 className="w-4 h-4" />
                      )}
                      {tx('orders.delete')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Clear Selection */}
          <button
            onClick={onClearSelection}
            className="btn px-2 text-white hover:bg-white/20"
            title={tx('orders.clearSelection')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {showShipModal && (
        <Modal title={tx('orders.shipped2', selectedCount)} onClose={() => setShowShipModal(false)}>
          <p className="text-sm text-gray-600 dark:text-gray-300 mb-3">
            {tx('orders.theStatusWillChangeTo')}
          </p>
          <select
            aria-label={tx('orders.noteTemplate')}
            value={shipTemplate}
            onChange={(e) => setShipTemplate(e.target.value)}
            className="input w-full"
          >
            <option value="">{tx('orders.noNote')}</option>
            {noteTemplates.map((t) => (
              <option key={t.id} value={t.text}>
                {t.text.length > 60 ? t.text.slice(0, 60) + '…' : t.text}
              </option>
            ))}
          </select>
          <button
            onClick={async () => {
              setShowShipModal(false);
              await onMarkShipped?.(shipTemplate || null);
            }}
            className="btn btn-primary mt-4 w-full"
          >
            {tx('orders.confirm')}
          </button>
        </Modal>
      )}

      {/* Click outside to close dropdowns */}
      {(showStatusDropdown || showDeleteConfirm) && (
        <div
          className="fixed inset-0 z-10"
          role="presentation"
          onClick={() => {
            setShowStatusDropdown(false);
            setShowDeleteConfirm(false);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setShowStatusDropdown(false);
              setShowDeleteConfirm(false);
            }
          }}
        />
      )}
    </div>
  );
}

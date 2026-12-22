import React, { memo, useEffect, useCallback } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import Modal from './Modal';
import { tx } from '../utils/i18n';
import { isAppLocked } from '../stores/appSettingsStore';

type DialogVariant = 'danger' | 'warning' | 'info';

interface ConfirmDialogProps {
  isOpen: boolean;
  title?: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: DialogVariant;
  onConfirm: () => void;
  onCancel: () => void;
  isLoading?: boolean;
}

interface VariantStyles {
  icon: string;
  iconBg: string;
  button: string;
}

/**
 * ConfirmDialog - Accessible modal dialog to replace window.confirm()
 */
const ConfirmDialog = memo(function ConfirmDialog({
  isOpen,
  title = 'Confirm Action',
  message = tx('rest.areYouSureYouWant'),
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  variant = 'danger',
  onConfirm,
  onCancel,
  isLoading = false,
}: ConfirmDialogProps): React.ReactElement | null {
  const handleKeyDown = useCallback(
    (e: KeyboardEvent): void => {
      if (!isOpen || isAppLocked()) return;

      if (e.key === 'Enter' && !isLoading && !(e.target instanceof HTMLButtonElement)) {
        // a focused button handles Enter itself, so Enter on Cancel never confirms
        e.preventDefault();
        onConfirm();
      }
    },
    [isOpen, onConfirm, isLoading]
  );

  useEffect(() => {
    if (isOpen) {
      document.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = '';
    };
  }, [isOpen, handleKeyDown]);

  if (!isOpen) return null;

  const variantStyles: Record<DialogVariant, VariantStyles> = {
    danger: {
      icon: 'text-red-600 dark:text-red-400',
      iconBg: 'bg-red-100 dark:bg-red-900/30',
      button: 'bg-red-600 hover:bg-red-700 text-white',
    },
    warning: {
      icon: 'text-yellow-600 dark:text-yellow-400',
      iconBg: 'bg-yellow-100 dark:bg-yellow-900/30',
      button: 'bg-yellow-600 hover:bg-yellow-700 text-white',
    },
    info: {
      icon: 'text-blue-600 dark:text-blue-400',
      iconBg: 'bg-blue-100 dark:bg-blue-900/30',
      button: 'bg-blue-600 hover:bg-blue-700 text-white',
    },
  };

  const styles = variantStyles[variant] || variantStyles.danger;

  return (
    <Modal
      onClose={onCancel}
      aria-labelledby="modal-title"
      className="modal-panel relative overflow-hidden text-left w-full max-w-lg mx-4"
    >
      <button
        onClick={onCancel}
        className="btn-icon absolute right-3 top-3"
        aria-label={tx('common.close')}
      >
        <X className="h-5 w-5" />
      </button>

      <div className="p-6">
        <div className="flex items-start gap-4">
          <div
            className={`flex-shrink-0 flex items-center justify-center h-12 w-12 rounded-full ${styles.iconBg}`}
          >
            <AlertTriangle className={`h-6 w-6 ${styles.icon}`} />
          </div>

          <div className="flex-1 pt-1">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white" id="modal-title">
              {title}
            </h3>
            <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">{message}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-row-reverse gap-2 border-t border-gray-200 dark:border-gray-700 px-6 py-4">
        <button
          type="button"
          onClick={onConfirm}
          disabled={isLoading}
          className={`btn ${styles.button}`}
        >
          {isLoading ? (
            <span className="flex items-center gap-2">
              <svg
                className="animate-spin h-4 w-4"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
              {tx('common.processing')}
            </span>
          ) : (
            confirmLabel
          )}
        </button>
        <button type="button" onClick={onCancel} disabled={isLoading} className="btn btn-secondary">
          {cancelLabel}
        </button>
      </div>
    </Modal>
  );
});

export default ConfirmDialog;

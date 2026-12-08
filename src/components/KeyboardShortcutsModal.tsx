import React from 'react';
import { X, Keyboard } from 'lucide-react';
import { useIsMac } from '../hooks/useKeyboardShortcut';
import Modal from './Modal';
import { tx, wordLabel } from '../utils/i18n';

interface ShortcutEntry {
  keys: string[];
  description: string;
}

interface ShortcutCategory {
  category: string;
  shortcuts: ShortcutEntry[];
}

const SHORTCUT_CATEGORIES: ShortcutCategory[] = [
  {
    category: 'Navigation',
    shortcuts: [
      {
        keys: ['⌘K', 'Ctrl+K'],
        get description() {
          return tx('common.openCommandPaletteQuickSearch');
        },
      },
      {
        keys: ['⌘P', 'Ctrl+P'],
        get description() {
          return tx('common.openCommandPalette');
        },
      },
      {
        keys: ['Alt+H'],
        get description() {
          return tx('common.goToDashboard');
        },
      },
      {
        keys: ['Alt+O'],
        get description() {
          return tx('common.goToOrders');
        },
      },
      {
        keys: ['Alt+P'],
        get description() {
          return tx('common.goToProducts');
        },
      },
      {
        keys: ['Alt+C'],
        get description() {
          return tx('common.goToCustomers');
        },
      },
      {
        keys: ['Alt+U'],
        get description() {
          return tx('common.goToCoupons');
        },
      },
    ],
  },
  {
    category: 'Data',
    shortcuts: [
      {
        keys: ['⌘R', 'Ctrl+R'],
        get description() {
          return tx('common.refreshReloadPage');
        },
      },
      {
        keys: ['⌘N', 'Ctrl+N'],
        get description() {
          return tx('common.navigateToProductsCreateNew');
        },
      },
    ],
  },
  {
    category: 'General',
    shortcuts: [
      {
        keys: ['?', 'Ctrl+/'],
        get description() {
          return tx('common.showThisKeyboardShortcutsHelp');
        },
      },
      {
        keys: ['Esc'],
        get description() {
          return tx('common.closeModalDismissOverlay');
        },
      },
    ],
  },
];

interface KeyboardShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function Kbd({ children }: { children: React.ReactNode }): React.ReactElement {
  return (
    <kbd className="inline-flex items-center px-1.5 py-0.5 bg-gray-100 dark:bg-gray-700 border border-gray-300 dark:border-gray-500 rounded text-xs font-mono text-gray-700 dark:text-gray-300">
      {children}
    </kbd>
  );
}

function KeyboardShortcutsModal({
  isOpen,
  onClose,
}: KeyboardShortcutsModalProps): React.ReactElement | null {
  const isMac = useIsMac();

  if (!isOpen) return null;

  return (
    <Modal
      onClose={onClose}
      aria-label={tx('common.keyboardShortcuts2')}
      className="modal-panel relative w-full max-w-lg mx-4 overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2">
          <Keyboard className="w-5 h-5 text-blue-600 dark:text-blue-400" />
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">
            {tx('common.keyboardShortcuts2')}
          </h2>
        </div>
        <button onClick={onClose} className="btn-icon" aria-label={tx('common.close')}>
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Shortcut list */}
      <div className="divide-y divide-gray-100 dark:divide-gray-700 max-h-[60vh] overflow-y-auto">
        {SHORTCUT_CATEGORIES.map(({ category, shortcuts }) => (
          <div key={category} className="px-5 py-3">
            <div className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider mb-2">
              {wordLabel(category)}
            </div>
            <ul className="space-y-2">
              {shortcuts.map(({ keys, description }) => (
                <li key={description} className="flex items-center justify-between gap-4">
                  <span className="text-sm text-gray-700 dark:text-gray-300">{description}</span>
                  <span className="flex items-center gap-1 flex-shrink-0">
                    {/* Show Mac key on Mac, Windows key on Windows — fall back to both */}
                    {keys.length === 2 ? (
                      <Kbd>{isMac ? keys[0] : keys[1]}</Kbd>
                    ) : (
                      <Kbd>{keys[0]}</Kbd>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      {/* Footer */}
      <div className="px-5 py-3 border-t border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-700/50">
        <p className="text-xs text-gray-500 dark:text-gray-400 text-center">
          {tx('common.press')}
          <Kbd>?</Kbd>
          {tx('common.or')}
          <Kbd>Ctrl+/</Kbd>
          {tx('common.toOpenThisPanelAt')}
        </p>
      </div>
    </Modal>
  );
}

export default KeyboardShortcutsModal;

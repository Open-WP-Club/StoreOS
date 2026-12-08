import { ReactElement } from 'react';
import { StickyNote, X, Trash2 } from 'lucide-react';
import { tx } from '../utils/i18n';

interface POSScratchpadProps {
  note: string;
  onNoteChange: (note: string) => void;
  onClear: () => void;
  onClose: () => void;
}

/**
 * Scratchpad note popup for the POS page.
 */
export function POSScratchpad({
  note,
  onNoteChange,
  onClear,
  onClose,
}: POSScratchpadProps): ReactElement {
  return (
    <div className="absolute top-16 right-4 z-50 bg-yellow-50 dark:bg-gray-800 rounded-xl shadow-xl border border-yellow-200 dark:border-yellow-700 p-4 w-80">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <StickyNote className="w-4 h-4 text-yellow-600" />
          {tx('pos.scratchpad')}
        </h3>
        <div className="flex items-center gap-2">
          {note.trim() && (
            <button
              onClick={onClear}
              className="btn-icon hover:text-red-600 dark:hover:text-red-400"
              title={tx('pos.clear')}
              aria-label={tx('pos.clearScratchpad')}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
          <button onClick={onClose} aria-label={tx('pos.close')} className="btn-icon">
            <X className="w-4 h-4 text-gray-400" />
          </button>
        </div>
      </div>
      <textarea
        value={note}
        onChange={(e) => onNoteChange(e.target.value)}
        placeholder={tx('pos.writeSomething')}
        rows={6}
        className="input w-full resize-none"
      />
      <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
        {tx('pos.savedAutomatically')}
      </p>
    </div>
  );
}

export default POSScratchpad;

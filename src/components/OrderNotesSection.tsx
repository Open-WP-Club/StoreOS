import { ReactElement, FormEvent, useState } from 'react';
import { MessageSquare, Send, Trash2, Loader2 } from 'lucide-react';
import useAppSettings from '../stores/appSettingsStore';
import NoteTemplatesModal from './NoteTemplatesModal';
import { getAppLocale } from '../utils/dateTime';
import type { OrderNote } from '../types';
import { tx } from '../utils/i18n';

interface OrderNotesSectionProps {
  notes: OrderNote[];
  newNote: string;
  isCustomerNote: boolean;
  loadingNotes: boolean;
  savingNote: boolean;
  deletingNoteId: number | null;
  onNewNoteChange: (note: string) => void;
  onIsCustomerNoteChange: (value: boolean) => void;
  onAddNote: (e: FormEvent) => Promise<void>;
  onDeleteNote: (noteId: number) => Promise<void>;
}

/**
 * Order notes section: add note form + notes list.
 */
export function OrderNotesSection({
  notes,
  newNote,
  isCustomerNote,
  loadingNotes,
  savingNote,
  deletingNoteId,
  onNewNoteChange,
  onIsCustomerNoteChange,
  onAddNote,
  onDeleteNote,
}: OrderNotesSectionProps): ReactElement {
  const templates = useAppSettings((s) => s.noteTemplates);
  const [showTemplates, setShowTemplates] = useState(false);
  return (
    <div className="card overflow-hidden transition-colors">
      <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
          <MessageSquare className="w-5 h-5" />
          {tx('orders.notes')}
        </h2>
        {loadingNotes && <Loader2 className="w-4 h-4 animate-spin text-gray-400" />}
      </div>
      <div className="px-6 py-4 space-y-4">
        {/* Add new note form */}
        <form onSubmit={onAddNote} className="space-y-3">
          <div className="flex items-center gap-2">
            <select
              aria-label={tx('orders.noteTemplate')}
              value=""
              onChange={(e) => e.target.value && onNewNoteChange(e.target.value)}
              className="input flex-1 input-sm"
            >
              <option value="">{tx('orders.template')}</option>
              {templates.map((t) => (
                <option key={t.id} value={t.text}>
                  {t.text.length > 60 ? t.text.slice(0, 60) + '…' : t.text}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowTemplates(true)}
              className="btn-link text-sm"
            >
              {tx('orders.templates')}
            </button>
          </div>
          {showTemplates && <NoteTemplatesModal onClose={() => setShowTemplates(false)} />}
          <textarea
            value={newNote}
            onChange={(e) => onNewNoteChange(e.target.value)}
            placeholder={tx('orders.addANote')}
            className="input w-full resize-none"
            rows={3}
          />
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
              <input
                type="checkbox"
                checked={isCustomerNote}
                onChange={(e) => onIsCustomerNoteChange(e.target.checked)}
                className="w-4 h-4 text-blue-600 border-gray-300 focus:ring-blue-500"
              />
              {tx('orders.visibleToTheCustomer')}
            </label>
            <button
              type="submit"
              disabled={!newNote.trim() || savingNote}
              className="btn btn-sm btn-primary"
            >
              {savingNote ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              {tx('orders.add')}
            </button>
          </div>
        </form>

        {/* Notes list */}
        {notes.length > 0 ? (
          <div className="space-y-3 mt-4 pt-4 border-t border-gray-200 dark:border-gray-700">
            {notes.map((note) => (
              <div
                key={note.id}
                className={`p-3 rounded-lg ${
                  note.customer_note
                    ? 'bg-blue-50 dark:bg-blue-900/30 border border-blue-200 dark:border-blue-800'
                    : 'bg-gray-50 dark:bg-gray-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1">
                    <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">
                      {note.note}
                    </p>
                    <div className="mt-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
                      <span>{note.author}</span>
                      <span>•</span>
                      <span>{new Date(note.date_created).toLocaleString(getAppLocale())}</span>
                      {note.customer_note && (
                        <>
                          <span>•</span>
                          <span className="text-blue-600 dark:text-blue-400">
                            {tx('orders.visibleToTheCustomer')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={() => onDeleteNote(note.id)}
                    disabled={deletingNoteId === note.id}
                    className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
                    title={tx('orders.deleteNote')}
                  >
                    {deletingNoteId === note.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Trash2 className="w-4 h-4" />
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : !loadingNotes ? (
          <p className="text-sm text-gray-500 dark:text-gray-400 text-center py-2">
            {tx('orders.noNotes')}
          </p>
        ) : null}
      </div>
    </div>
  );
}

export default OrderNotesSection;

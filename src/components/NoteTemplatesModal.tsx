import { ReactElement, useState } from 'react';
import { Plus, Trash2, Check } from 'lucide-react';
import Modal from './Modal';
import useAppSettings from '../stores/appSettingsStore';
import { tx } from '../utils/i18n';

const inputCls = 'input input-sm flex-1';

/** Add / edit / delete canned note templates. */
export default function NoteTemplatesModal({ onClose }: { onClose: () => void }): ReactElement {
  const templates = useAppSettings((s) => s.noteTemplates);
  const add = useAppSettings((s) => s.addNoteTemplate);
  const update = useAppSettings((s) => s.updateNoteTemplate);
  const remove = useAppSettings((s) => s.deleteNoteTemplate);
  const [draft, setDraft] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});

  return (
    <Modal title={tx('orders.noteTemplates')} onClose={onClose}>
      <div className="space-y-2 max-h-72 overflow-y-auto">
        {templates.length === 0 && (
          <p className="text-sm text-gray-500 dark:text-gray-400">{tx('orders.noTemplates')}</p>
        )}
        {templates.map((t) => {
          const val = edits[t.id] ?? t.text;
          return (
            <div key={t.id} className="flex items-center gap-2">
              <input
                aria-label={tx('orders.template2')}
                className={inputCls}
                value={val}
                onChange={(e) => setEdits({ ...edits, [t.id]: e.target.value })}
              />
              {val !== t.text && (
                <button
                  aria-label={tx('orders.saveTemplate')}
                  onClick={() => {
                    update(t.id, val);
                    setEdits(({ [t.id]: _drop, ...rest }) => rest);
                  }}
                  className="btn-icon btn-icon-sm text-green-600 dark:text-green-400"
                >
                  <Check className="w-4 h-4" />
                </button>
              )}
              <button
                aria-label={tx('orders.deleteTemplate')}
                onClick={() => remove(t.id)}
                className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          );
        })}
      </div>
      <form
        className="flex items-center gap-2 mt-4"
        onSubmit={(e) => {
          e.preventDefault();
          add(draft);
          setDraft('');
        }}
      >
        <input
          aria-label={tx('orders.newTemplate')}
          className={inputCls}
          placeholder={tx('orders.newTemplate2')}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label={tx('orders.addTemplate')}
          className="btn btn-primary btn-sm"
        >
          <Plus className="w-4 h-4" />
        </button>
      </form>
    </Modal>
  );
}

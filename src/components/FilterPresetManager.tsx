import React, { useState } from 'react';
import { confirmAction } from './confirmAction';
import { Pencil, Save, Star, Trash2, X } from 'lucide-react';
import { useStoreConfig, useSearch } from '../stores';
import Modal from './Modal';
import type { FilterPreset, SortState } from '../types';

type FilterType = 'products' | 'orders' | 'customers';

interface FilterPresetManagerProps {
  type: FilterType;
  currentFilters: Record<string, unknown>;
  currentSearch?: string;
  currentPageSize?: number;
  currentSort?: SortState | null;
  currentHiddenColumns?: string[];
  onApplyPreset?: (filters: Record<string, unknown>, preset: FilterPreset) => void;
  onSaveSuccess?: (preset: FilterPreset) => void;
}

/**
 * FilterPresetManager - Manage saved filter presets
 */
function FilterPresetManager({
  type,
  currentFilters,
  currentSearch,
  currentPageSize,
  currentSort,
  currentHiddenColumns,
  onApplyPreset,
  onSaveSuccess,
}: FilterPresetManagerProps): React.ReactElement {
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [showSaveModal, setShowSaveModal] = useState<boolean>(false);
  const [presetName, setPresetName] = useState<string>('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [saveAsGlobal, setSaveAsGlobal] = useState<boolean>(false);

  const getFilterPresetsForType = useSearch((state) => state.getFilterPresetsForType);
  const addFilterPreset = useSearch((state) => state.addFilterPreset);
  const deleteFilterPreset = useSearch((state) => state.deleteFilterPreset);
  const renameFilterPreset = useSearch((state) => state.renameFilterPreset);

  const currentStore = useStoreConfig((state) => state.getCurrentStore());
  const presets = getFilterPresetsForType(type, currentStore?.id ?? null);

  const handleSavePreset = (): void => {
    if (!presetName.trim()) return;

    const preset = addFilterPreset({
      name: presetName.trim(),
      type,
      filters: currentFilters,
      search: currentSearch,
      pageSize: currentPageSize,
      sort: currentSort,
      hiddenColumns: currentHiddenColumns,
      storeId: saveAsGlobal ? 'all' : (currentStore?.id ?? null),
    });

    setPresetName('');
    setSaveAsGlobal(false);
    setShowSaveModal(false);
    setIsOpen(false);

    if (onSaveSuccess) {
      onSaveSuccess(preset);
    }
  };

  const handleApplyPreset = (preset: FilterPreset): void => {
    if (onApplyPreset) {
      onApplyPreset(preset.filters, preset);
    }
    setIsOpen(false);
  };

  const handleDeletePreset = async (presetId: string): Promise<void> => {
    const ok = await confirmAction({
      title: 'Delete filter preset',
      message: 'Delete this filter preset?',
      confirmLabel: 'Delete',
    });
    if (ok) {
      deleteFilterPreset(presetId);
    }
  };

  const handleRenamePreset = (preset: FilterPreset): void => {
    setRenaming({ id: preset.id, name: preset.name });
    setIsOpen(false);
  };

  const submitRename = (): void => {
    if (renaming?.name.trim()) renameFilterPreset(renaming.id, renaming.name.trim());
    setRenaming(null);
  };

  // Check if there are any active filters (a search term counts)
  const hasActiveFilters =
    !!currentSearch?.trim() ||
    (currentFilters &&
      Object.keys(currentFilters).some((key) => {
        const value = currentFilters[key];
        return value !== undefined && value !== null && value !== '' && value !== 'all';
      }));

  return (
    <div className="relative">
      {/* Main Button */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="btn btn-secondary"
        title="Manage filter presets"
      >
        <Star className="w-4 h-4" />
        <span>Presets</span>
        {presets.length > 0 && (
          <span className="bg-blue-600 text-white px-1.5 py-0.5 rounded-full text-xs">
            {presets.length}
          </span>
        )}
      </button>

      {/* Dropdown Menu */}
      {isOpen && (
        <>
          <div
            role="button"
            tabIndex={0}
            aria-label="Close menu"
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
            onKeyDown={(e) => e.key === 'Escape' && setIsOpen(false)}
          />
          <div className="absolute right-0 mt-2 w-80 bg-white dark:bg-gray-800 rounded-xl shadow-xl border border-gray-200 dark:border-gray-700 z-50">
            <div className="p-3 border-b border-gray-200 dark:border-gray-700">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">
                  Filter Presets
                </h3>
                <button onClick={() => setIsOpen(false)} className="btn-icon btn-icon-sm">
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto">
              {presets.length === 0 ? (
                <div className="p-4 text-center text-sm text-gray-500 dark:text-gray-400">
                  No saved presets yet
                </div>
              ) : (
                <div className="py-1">
                  {presets.map((preset) => (
                    <div
                      key={preset.id}
                      className="flex items-center justify-between px-3 py-2 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors group"
                    >
                      <button
                        onClick={() => handleApplyPreset(preset)}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="flex items-center gap-2">
                          <Star className="w-3 h-3 text-purple-500 flex-shrink-0" />
                          <span className="text-sm text-gray-900 dark:text-white truncate">
                            {preset.name}
                          </span>
                          {preset.storeId === 'all' && (
                            <span className="text-xs bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400 px-1.5 py-0.5 rounded-full">
                              Global
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                          {Object.keys(preset.filters).length} filter
                          {Object.keys(preset.filters).length !== 1 ? 's' : ''}
                          {preset.pageSize ? ` · ${preset.pageSize}/page` : ''}
                        </div>
                      </button>
                      <button
                        onClick={() => handleRenamePreset(preset)}
                        aria-label={`Rename ${preset.name}`}
                        className="btn-icon btn-icon-sm ml-1 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => handleDeletePreset(preset.id)}
                        className="btn-icon btn-icon-sm hover:text-red-600 dark:hover:text-red-400 opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Save Current Filters Button */}
            <div className="p-3 border-t border-gray-200 dark:border-gray-700">
              <button
                onClick={() => {
                  setShowSaveModal(true);
                  setIsOpen(false);
                }}
                disabled={!hasActiveFilters}
                className="btn btn-primary w-full"
              >
                <Save className="w-4 h-4" />
                Save Current Filters
              </button>
            </div>
          </div>
        </>
      )}

      {renaming && (
        <Modal title="Rename view" onClose={() => setRenaming(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitRename();
            }}
          >
            <input
              // eslint-disable-next-line jsx-a11y/no-autofocus -- dialog's only field
              autoFocus
              aria-label="View name"
              value={renaming.name}
              onChange={(e) => setRenaming({ ...renaming, name: e.target.value })}
              className="input w-full"
            />
            <div className="flex justify-end gap-2 mt-4">
              <button type="button" onClick={() => setRenaming(null)} className="btn btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">
                Rename
              </button>
            </div>
          </form>
        </Modal>
      )}

      {/* Save Modal */}
      {showSaveModal && (
        <Modal
          onClose={() => setShowSaveModal(false)}
          aria-label="Save Filter Preset"
          className="modal-panel relative w-full max-w-md mx-4"
        >
          <div className="p-6">
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">
              Save Filter Preset
            </h3>

            <div className="space-y-4">
              <div>
                <label
                  htmlFor="preset-name"
                  className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1"
                >
                  Preset Name
                </label>
                <input
                  id="preset-name"
                  type="text"
                  value={presetName}
                  onChange={(e) => setPresetName(e.target.value)}
                  placeholder="e.g., Low Stock Products"
                  className="input w-full"
                />
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="saveAsGlobal"
                  checked={saveAsGlobal}
                  onChange={(e) => setSaveAsGlobal(e.target.checked)}
                  className="w-4 h-4 text-purple-600 border-gray-300 focus:ring-purple-500"
                />
                <label htmlFor="saveAsGlobal" className="text-sm text-gray-700 dark:text-gray-300">
                  Available for all stores
                </label>
              </div>

              <div className="bg-gray-50 dark:bg-gray-700 rounded-lg p-3">
                <p className="text-xs text-gray-600 dark:text-gray-400">
                  <strong>Active Filters:</strong>
                </p>
                <ul className="mt-1 text-xs text-gray-500 dark:text-gray-400 space-y-0.5">
                  {Object.entries(currentFilters || {}).map(([key, value]) => {
                    if (value && value !== 'all') {
                      return (
                        <li key={key}>
                          &bull; {key}:{' '}
                          {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                        </li>
                      );
                    }
                    return null;
                  })}
                </ul>
              </div>
            </div>

            <div className="flex justify-end gap-2 mt-6">
              <button
                onClick={() => {
                  setShowSaveModal(false);
                  setPresetName('');
                  setSaveAsGlobal(false);
                }}
                className="btn btn-secondary"
              >
                Cancel
              </button>
              <button
                onClick={handleSavePreset}
                disabled={!presetName.trim()}
                className="btn btn-primary"
              >
                Save Preset
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default FilterPresetManager;

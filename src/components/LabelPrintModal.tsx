import React, { useState } from 'react';
import { code128Modules, LABEL_SIZES, renderLabelsHtml } from '../utils/barcodeLabel';
import { printHtml } from '../utils/printReceipt';
import { exportLabelsPDF } from '../utils/pdfExport';
import { formatPrice } from '../utils/currency';
import useAppSettings from '../stores/appSettingsStore';
import Modal from './Modal';
import type { Product } from '../types';
import { tx, enSuffix, wordLabel } from '../utils/i18n';

interface LabelPrintModalProps {
  products: Product[];
  currencySymbol: string | null;
  onClose: () => void;
  showToast: (message: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

const MAX_HTML = 190 * 1024; // main process rejects > 200 KB
const inputCls = 'input input-sm';
const btnCls = 'btn btn-sm';

const LabelPrintModal: React.FC<LabelPrintModalProps> = ({
  products,
  currencySymbol,
  onClose,
  showToast,
}) => {
  const defaultPrinter = useAppSettings((s) => s.defaultPrinter);
  const [sizeId, setSizeId] = useState(LABEL_SIZES[0]!.id);
  const [showName, setShowName] = useState(true);
  const [showPrice, setShowPrice] = useState(true);
  const [showSku, setShowSku] = useState(true);
  const [copies, setCopies] = useState(1);
  const [busy, setBusy] = useState(false);

  const size = LABEL_SIZES.find((s) => s.id === sizeId) ?? LABEL_SIZES[0]!;
  const items = products.map((p) => ({ name: p.name, sku: p.sku || '', price: p.price || '' }));
  const n = Math.max(1, Math.min(100, Math.floor(copies) || 1));
  const noSku = items.filter((i) => !i.sku).length;
  const noEncode = items.filter((i) => i.sku && !code128Modules(i.sku)).length;

  const handlePrint = async (): Promise<void> => {
    const html = renderLabelsHtml(items, {
      size,
      showName,
      showPrice,
      showSku,
      copies: n,
      currencySymbol,
    });
    if (html.length > MAX_HTML) {
      showToast(tx('products.tooManyLabelsAtOnce'), 'error');
      return;
    }
    setBusy(true);
    const result = await printHtml(html, defaultPrinter);
    setBusy(false);
    // A cancelled print dialog keeps the modal open, without an error.
    if (result === 'ok') onClose();
    else if (result === 'failed') showToast(tx('products.printingFailedOrIsUnavailable'), 'error');
  };

  const handlePdf = async (): Promise<void> => {
    const labels = items.flatMap((i) =>
      Array.from({ length: n }, () => ({
        lines: [
          ...(showName ? [i.name] : []),
          ...(showSku && i.sku ? [i.sku] : []),
          ...(showPrice && i.price ? [formatPrice(i.price, currencySymbol)] : []),
        ],
        modules: showSku ? code128Modules(i.sku) : null,
      }))
    );
    setBusy(true);
    try {
      await exportLabelsPDF(labels, size, 'labels.pdf');
    } catch {
      showToast(tx('orders.pdfExportFailed'), 'error');
    }
    setBusy(false);
  };

  return (
    <Modal
      onClose={onClose}
      title={tx('orders.printLabels')}
      className="modal-panel w-full max-w-md mx-4 p-5 text-gray-900 dark:text-white"
    >
      <div className="space-y-3 text-sm">
        <p className="text-gray-600 dark:text-gray-300">
          {tx('products.product', products.length)}
          {products.length !== 1 ? enSuffix('s') : ''}
          {tx('misc.selected')}
        </p>
        <label className="flex items-center justify-between gap-3">
          {tx('products.labelSize')}
          <select value={sizeId} onChange={(e) => setSizeId(e.target.value)} className={inputCls}>
            {LABEL_SIZES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center justify-between gap-3">
          {tx('products.copiesPerProduct')}
          <input
            type="number"
            min={1}
            max={100}
            value={copies}
            onChange={(e) => setCopies(Number(e.target.value))}
            className={`${inputCls} w-20`}
          />
        </label>
        <div className="flex gap-4">
          {(
            [
              [wordLabel('Name'), showName, setShowName],
              [wordLabel('Price'), showPrice, setShowPrice],
              ['SKU + barcode', showSku, setShowSku],
            ] as const
          ).map(([label, val, set]) => (
            <label key={label} className="flex items-center gap-1.5">
              <input type="checkbox" checked={val} onChange={(e) => set(e.target.checked)} />
              {label}
            </label>
          ))}
        </div>
        {showSku && noSku > 0 && (
          <p className="text-amber-600 dark:text-amber-400">
            {tx('products.product', noSku)}
            {noSku !== 1 ? enSuffix('s have') : enSuffix(' has')}
            {tx('products.noSkuSoNoBarcode')}
          </p>
        )}
        {showSku && noEncode > 0 && (
          <p className="text-amber-600 dark:text-amber-400">
            {tx('products.skuNotEncodable', noEncode)}
          </p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <button onClick={onClose} className={`${btnCls} btn-secondary`}>
            {tx('orders.cancel')}
          </button>
          <button
            onClick={() => void handlePdf()}
            disabled={busy}
            className={`${btnCls} btn-secondary`}
          >
            {tx('products.pdf')}
          </button>
          <button
            onClick={() => void handlePrint()}
            disabled={busy}
            className={`${btnCls} btn-primary`}
          >
            {tx('orders.print')}
          </button>
        </div>
      </div>
    </Modal>
  );
};

export default LabelPrintModal;

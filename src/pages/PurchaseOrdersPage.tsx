import { statusLabel, wordLabel } from '../utils/i18n';
import React, { useState } from 'react';
import {} from 'lucide-react';
import { useStoreConfig, useCache } from '../stores';
import useSuppliers, { getStoreData, type PurchaseOrder } from '../stores/suppliersStore';
import useAppSettings from '../stores/appSettingsStore';
import { t } from '../utils/i18n';
import { useStockUpdater } from '../hooks/useStockUpdater';
import { useToast } from '../hooks/useToast';
import { exportToCSV } from '../utils/csvExport';
import { exportTableToPDF } from '../utils/pdfExport';
import { poExportColumns, poExportRows, poTotal } from '../utils/purchaseOrders';
import { getCost } from '../utils/costPrice';
import ExportMenu from '../components/ExportMenu';
import PageHeader from '../components/PageHeader';
import EmptyState from '../components/EmptyState';
import ToastContainer from '../components/ToastContainer';
import { EMPTY_PRODUCTS } from '../constants';
import { tx } from '../utils/i18n';

const inputCls = 'input input-sm';
const btnCls = 'btn btn-secondary btn-sm';
const primaryCls = 'btn btn-primary btn-sm';
const emptySupplier = { name: '', contact: '', email: '', phone: '', notes: '' };

const PurchaseOrdersPage: React.FC = (): React.ReactElement => {
  const currentStore = useStoreConfig((s) => s.getCurrentStore());
  const products = useCache((s) => s.cache.products?.data || EMPTY_PRODUCTS);
  const data = useSuppliers((s) => getStoreData(s.byStore, currentStore?.id ?? ''));
  const actions = useSuppliers((s) => s);
  const { toasts, showToast, removeToast } = useToast();
  const { applyStockCount, updateCost } = useStockUpdater({
    getProducts: () => useCache.getState().cache.products?.data ?? [],
    setProducts: () => undefined, // useStockUpdater already writes the cache
    showToast,
  });

  const [supplierForm, setSupplierForm] = useState(emptySupplier);
  const [editingId, setEditingId] = useState<string | null>(null);
  const language = useAppSettings((s) => s.language);
  const [newPoSupplier, setNewPoSupplier] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [receiveQty, setReceiveQty] = useState<Record<number, string>>({});
  const [addProduct, setAddProduct] = useState('');

  if (!currentStore) {
    return (
      <EmptyState
        title={tx('orders.noStoreSelected')}
        description={tx('products.selectAStoreFirst')}
      />
    );
  }
  const storeId = currentStore.id;
  const open = data.orders.find((o) => o.id === openId);
  const editable = open?.status === 'draft';

  const resetSupplierForm = (): void => {
    setEditingId(null);
    setSupplierForm(emptySupplier);
  };
  // The edited supplier was deleted or the store was switched
  if (editingId && !data.suppliers.some((s) => s.id === editingId)) resetSupplierForm();

  const setLines = (o: PurchaseOrder, lines: PurchaseOrder['lines']): void =>
    actions.updateOrder(storeId, o.id, { lines });

  const handleReceive = async (o: PurchaseOrder): Promise<void> => {
    const qtys: Record<number, number> = {};
    for (const l of o.lines) {
      const q = Math.min(
        Math.floor(Number(receiveQty[l.productId] ?? l.qty - l.received) || 0),
        l.qty - l.received
      );
      if (q > 0) qtys[l.productId] = q;
    }
    const changes = Object.entries(qtys).flatMap(([id, q]) => {
      const p = products.find((x) => x.id === Number(id));
      return p?.manage_stock ? [{ productId: p.id, counted: (p.stock_quantity ?? 0) + q }] : [];
    });
    if (Object.keys(qtys).length === 0) return;
    // Same offline-aware path as Inventory > Receive stock.
    if (!(await applyStockCount(changes))) {
      showToast(tx('products.stockUpdateFailedThePurchase'), 'error');
      return;
    }
    // Keep the product cost current with what we actually paid
    for (const l of o.lines) {
      if (qtys[l.productId] && l.unitCost > 0) await updateCost(l.productId, l.unitCost);
    }
    actions.recordReceipt(storeId, o.id, qtys);
    setReceiveQty({});
    showToast(tx('products.stockReceived'), 'success');
  };

  const handleCSV = (o: PurchaseOrder): void => {
    exportToCSV(poExportRows(o), poExportColumns, `PO-${o.number}.csv`, { excelSep: true });
  };
  const handlePDF = (o: PurchaseOrder): void => {
    exportTableToPDF(poExportRows(o), poExportColumns, {
      title: tx('products.purchaseOrder', o.number, o.supplierName),
      filename: `PO-${o.number}.pdf`,
    }).catch(() => undefined);
  };

  return (
    <div className="p-6 space-y-6">
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      <PageHeader
        title={tx('common.purchaseOrders')}
        subtitle={tx('products.suppliersAndPurchaseOrdersAre')}
      />

      <section className="card p-4 space-y-3">
        <h3 className="font-semibold text-gray-900 dark:text-white">{tx('products.suppliers')}</h3>
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!supplierForm.name.trim()) return;
            const values = { ...supplierForm, name: supplierForm.name.trim() };
            if (editingId) actions.updateSupplier(storeId, editingId, values);
            else actions.addSupplier(storeId, values);
            resetSupplierForm();
          }}
        >
          {(['name', 'contact', 'email', 'phone', 'notes'] as const).map((k) => (
            <input
              key={k}
              aria-label={tx('products.supplier', k)}
              placeholder={k[0]?.toUpperCase() + k.slice(1)}
              value={supplierForm[k]}
              onChange={(e) => setSupplierForm({ ...supplierForm, [k]: e.target.value })}
              className={inputCls}
            />
          ))}
          <button type="submit" className={primaryCls}>
            {editingId ? t('save', language) : tx('products.addSupplier')}
          </button>
          {editingId && (
            <button type="button" className={btnCls} onClick={resetSupplierForm}>
              {t('cancel', language)}
            </button>
          )}
        </form>
        <ul className="text-sm text-gray-900 dark:text-gray-100 divide-y divide-gray-100 dark:divide-gray-700">
          {data.suppliers.map((s) => (
            <li key={s.id} className="py-1 flex items-center gap-3">
              <span className="font-medium">{s.name}</span>
              <span className="text-gray-500 dark:text-gray-400">
                {[s.contact, s.email, s.phone].filter(Boolean).join(' · ')}
              </span>
              <button
                className="btn-link ml-auto"
                aria-label={`${t('edit', language)} ${s.name}`}
                onClick={() => {
                  const { name, contact, email, phone, notes } = s;
                  setEditingId(s.id);
                  setSupplierForm({ name, contact, email, phone, notes });
                }}
              >
                {t('edit', language)}
              </button>
              <button
                className="btn-link text-red-600 dark:text-red-400"
                aria-label={tx('products.deleteSupplier', s.name)}
                onClick={() => actions.removeSupplier(storeId, s.id)}
              >
                {tx('orders.delete')}
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-gray-900 dark:text-white">{tx('common.orders')}</h3>
          <select
            aria-label={tx('products.newOrderSupplier')}
            value={newPoSupplier}
            onChange={(e) => setNewPoSupplier(e.target.value)}
            className={`ml-auto min-w-0 max-w-full ${inputCls}`}
          >
            <option value="">{tx('products.unassigned')}</option>
            {data.suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          <button
            className={primaryCls}
            onClick={() => {
              const s = data.suppliers.find((x) => x.id === newPoSupplier);
              const o = actions.addOrder(storeId, {
                supplierId: s?.id ?? null,
                supplierName: s?.name ?? wordLabel('Unassigned'),
                lines: [],
              });
              setOpenId(o.id);
            }}
          >
            {tx('products.newPurchaseOrder')}
          </button>
        </div>
        {data.orders.length === 0 ? (
          <p className="text-gray-500 dark:text-gray-400">
            {tx('products.noPurchaseOrdersYetCreate')}
          </p>
        ) : (
          <table className="w-full text-sm text-gray-900 dark:text-gray-100 [&_td+td]:pl-3 [&_th+th]:pl-3">
            <thead>
              <tr className="text-left text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-700">
                <th scope="col" className="py-2">
                  #
                </th>
                <th scope="col">{tx('products.supplier2')}</th>
                <th scope="col">{tx('orders.status')}</th>
                <th scope="col">{tx('orders.total')}</th>
                <th scope="col">{tx('products.created')}</th>
                <th scope="col" />
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.id} className="border-b border-gray-100 dark:border-gray-700">
                  <td className="py-2">{tx('products.po', o.number)}</td>
                  <td>{o.supplierName}</td>
                  <td>{statusLabel(o.status)}</td>
                  <td>{poTotal(o.lines).toFixed(2)}</td>
                  <td>{o.createdAt.slice(0, 10)}</td>
                  <td className="text-right">
                    <button
                      className={btnCls}
                      onClick={() => setOpenId(o.id === openId ? null : o.id)}
                    >
                      {o.id === openId ? tx('common.close2') : tx('products.open')}
                      {tx('products.po2', o.number)}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {open && (
        <section
          aria-label={tx('products.purchaseOrder2', open.number)}
          className="card p-4 space-y-3"
        >
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-semibold text-gray-900 dark:text-white">
              {tx('products.po3', open.number, open.supplierName, statusLabel(open.status))}
            </h3>
            <div className="ml-auto flex items-center gap-2">
              <ExportMenu
                onExportCSV={() => handleCSV(open)}
                onExportPDF={() => handlePDF(open)}
                disabled={open.lines.length === 0}
              />
              {open.status === 'draft' && (
                <button
                  className={primaryCls}
                  disabled={open.lines.length === 0}
                  onClick={() => actions.markOrdered(storeId, open.id)}
                >
                  {tx('products.markAsOrdered')}
                </button>
              )}
              <button
                className="btn-link text-red-600 dark:text-red-400"
                onClick={() => {
                  actions.removeOrder(storeId, open.id);
                  setOpenId(null);
                }}
              >
                {tx('products.deletePo')}
              </button>
            </div>
          </div>
          <table className="w-full text-sm text-gray-900 dark:text-gray-100 [&_td+td]:pl-3 [&_th+th]:pl-3">
            <thead>
              <tr className="text-left text-gray-600 dark:text-gray-300 border-b border-gray-200 dark:border-gray-700">
                <th scope="col" className="py-2">
                  {tx('orders.product')}
                </th>
                <th scope="col">{tx('orders.qty')}</th>
                <th scope="col">{tx('products.unitCost')}</th>
                <th scope="col">{tx('status.received')}</th>
                {open.status !== 'draft' && open.status !== 'received' && (
                  <th scope="col">{tx('products.receiveNow')}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {open.lines.map((l, i) => (
                <tr key={l.productId} className="border-b border-gray-100 dark:border-gray-700">
                  <td className="py-2">{l.name}</td>
                  <td>
                    {editable ? (
                      <input
                        type="number"
                        min={1}
                        aria-label={tx('products.quantity', l.name)}
                        className={`w-20 ${inputCls}`}
                        value={l.qty}
                        onChange={(e) =>
                          setLines(
                            open,
                            open.lines.map((x, j) =>
                              j === i
                                ? {
                                    ...x,
                                    qty: Math.max(1, Math.floor(Number(e.target.value) || 1)),
                                  }
                                : x
                            )
                          )
                        }
                      />
                    ) : (
                      l.qty
                    )}
                  </td>
                  <td>
                    {editable ? (
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        aria-label={tx('products.unitCost2', l.name)}
                        className={`w-24 ${inputCls}`}
                        value={l.unitCost}
                        onChange={(e) =>
                          setLines(
                            open,
                            open.lines.map((x, j) =>
                              j === i
                                ? { ...x, unitCost: Math.max(0, Number(e.target.value) || 0) }
                                : x
                            )
                          )
                        }
                      />
                    ) : (
                      l.unitCost.toFixed(2)
                    )}
                  </td>
                  <td>{l.received}</td>
                  {open.status !== 'draft' && open.status !== 'received' && (
                    <td>
                      <input
                        type="number"
                        min={0}
                        max={l.qty - l.received}
                        aria-label={tx('products.receive', l.name)}
                        className={`w-20 ${inputCls}`}
                        value={receiveQty[l.productId] ?? String(l.qty - l.received)}
                        onChange={(e) =>
                          setReceiveQty({ ...receiveQty, [l.productId]: e.target.value })
                        }
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {editable && (
            <div className="flex flex-wrap gap-2">
              <select
                aria-label={tx('products.addProduct')}
                value={addProduct}
                onChange={(e) => setAddProduct(e.target.value)}
                className={`min-w-0 max-w-full ${inputCls}`}
              >
                <option value="">{tx('products.addProduct2')}</option>
                {products
                  .filter((p) => !open.lines.some((l) => l.productId === p.id))
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
              </select>
              <button
                className={btnCls}
                disabled={!addProduct}
                onClick={() => {
                  const p = products.find((x) => x.id === Number(addProduct));
                  if (!p) return;
                  setLines(open, [
                    ...open.lines,
                    {
                      productId: p.id,
                      name: p.name,
                      sku: p.sku,
                      qty: 1,
                      unitCost: getCost(p) ?? 0,
                      received: 0,
                    },
                  ]);
                  setAddProduct('');
                }}
              >
                {tx('products.addLine')}
              </button>
            </div>
          )}
          {(open.status === 'ordered' || open.status === 'partial') && (
            <button className={primaryCls} onClick={() => handleReceive(open)}>
              {tx('products.receiveStock')}
            </button>
          )}
          <p className="text-right font-medium text-gray-900 dark:text-white">
            {tx('products.total', poTotal(open.lines).toFixed(2))}
          </p>
        </section>
      )}
    </div>
  );
};

export default PurchaseOrdersPage;

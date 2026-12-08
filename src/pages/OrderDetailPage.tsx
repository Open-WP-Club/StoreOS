import { getAppLocale } from '../utils/dateTime';
import { useState, useCallback, ReactElement } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { FileText, ClipboardList } from 'lucide-react';
import { useStoreConfig, useActivityLog } from '../stores';
import WooCommerceService from '../services/woocommerce';
import RefundModal from '../components/RefundModal';
import type { CreateRefundRequest, OrderRefundDetail } from '../types';
import { getOrderStatusColor } from '../constants';
import { exportOrderInvoice, exportPackingSlip } from '../utils/pdfExport';
import { useOrderDetail } from '../hooks/useOrderDetail';
import { useOrderNotes } from '../hooks/useOrderNotes';
import type { OrderLineItem } from '../types';
import ToastContainer from '../components/ToastContainer';
import PluginMetaPanel from '../components/PluginMetaPanel';
import WpAdminModal from '../components/WpAdminModal';
import ImageLightbox from '../components/ImageLightbox';
import OrderItemsTable from '../components/OrderItemsTable';
import OrderTrackingSection from '../components/OrderTrackingSection';
import OrderNotesSection from '../components/OrderNotesSection';
import OrderSidebar from '../components/OrderSidebar';
import { tx } from '../utils/i18n';

function OrderDetailPage(): ReactElement {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const activeStore = useStoreConfig((state) => state.getCurrentStore());

  const {
    order,
    loading,
    refreshing,
    error,
    updatingStatus,
    handleStatusUpdate,
    fetchOrderFromApi,
    showToast,
    toasts,
    removeToast,
  } = useOrderDetail(id);

  const notesHook = useOrderNotes(order, showToast);

  const logActivity = useActivityLog((state) => state.logActivity);
  const [refundOpen, setRefundOpen] = useState<boolean>(false);
  const [refunding, setRefunding] = useState<boolean>(false);
  const [priorRefunds, setPriorRefunds] = useState<OrderRefundDetail[] | null>(null);
  const [wpAdminUrl, setWpAdminUrl] = useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);
  const [lightboxIndex, setLightboxIndex] = useState<number>(0);

  // Get images from line items for lightbox
  const itemImages = (order?.line_items || [])
    .filter((item: OrderLineItem) => item.image?.src)
    .map((item: OrderLineItem) => ({
      src: item.image!.src,
      name: item.name,
    }));

  const openLightbox = (itemIndex: number): void => {
    const imageIndex = itemImages.findIndex(
      (img) => img.name === order?.line_items[itemIndex]?.name
    );
    if (imageIndex >= 0) {
      setLightboxIndex(imageIndex);
      setLightboxOpen(true);
    }
  };

  const handleOpenWpAdmin = useCallback((url: string): void => {
    setWpAdminUrl(url);
  }, []);

  const handleCloseWpAdmin = useCallback((): void => {
    setWpAdminUrl(null);
    fetchOrderFromApi(false);
  }, [fetchOrderFromApi]);

  // Refunds bypass useOfflineMutation: it has no refund operation type and a replayed
  // refund could double-refund, so we call the service directly and require connectivity.
  const openRefund = (): void => {
    if (!activeStore || !order) return;
    setPriorRefunds(null);
    setRefundOpen(true);
    void new WooCommerceService(activeStore).getOrderRefunds(order.id).then((res) => {
      if (res.success) setPriorRefunds(res.data);
      else {
        showToast(tx('orders.failedToLoadRefunds') + res.error, 'error');
        setRefundOpen(false);
      }
    });
  };

  const handleRefund = async (request: CreateRefundRequest): Promise<void> => {
    if (!activeStore || !order || refunding) return;
    setRefunding(true);
    try {
      const res = await new WooCommerceService(activeStore).createRefund(order.id, request);
      if (res.success) {
        logActivity({
          action: 'order_refunded',
          entityType: 'order',
          entityId: order.id,
          entityName: `Order #${order.number}`,
          storeId: activeStore.id ?? null,
          storeName: activeStore.name,
          details: tx(
            'rest.refunded',
            request.amount,
            request.api_restock ? tx('misc.restocked') : '',
            request.reason ? ` - ${request.reason}` : ''
          ),
        });
        showToast(tx('orders.refundCreated'), 'success');
        setRefundOpen(false);
        await fetchOrderFromApi(false);
      } else {
        showToast(tx('orders.refundFailed') + res.error, 'error');
      }
    } catch (err) {
      showToast(tx('orders.refundFailed') + (err as Error).message, 'error');
    } finally {
      setRefunding(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto"></div>
          <p className="mt-4 text-gray-600 dark:text-gray-400">{tx('orders.loadingOrder')}</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div>
        <div className="bg-red-50 dark:bg-red-900/30 border border-red-200 dark:border-red-800 rounded-lg p-4">
          <p className="text-red-800 dark:text-red-400">{tx('orders.error', error)}</p>
          <button onClick={() => navigate('/orders')} className="btn btn-secondary mt-4">
            {tx('orders.backToOrders')}
          </button>
        </div>
      </div>
    );
  }

  if (!order) {
    return (
      <div>
        <div className="bg-yellow-50 dark:bg-yellow-900/30 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
          <p className="text-yellow-800 dark:text-yellow-400">{tx('orders.orderNotFound')}</p>
          <button onClick={() => navigate('/orders')} className="btn btn-secondary mt-4">
            {tx('orders.backToOrders')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="mb-6">
        <Link to="/orders" className="btn-link mb-4 text-sm">
          {tx('orders.backToOrders')}
        </Link>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold text-gray-900 dark:text-white">
              {tx('common.order', order.id)}
            </h1>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
              {tx('orders.placedOn', new Date(order.date_created).toLocaleString(getAppLocale()))}
            </p>
          </div>
          <div className="mt-4 sm:mt-0 flex flex-wrap items-center gap-3">
            {refreshing && (
              <span className="text-xs text-gray-500 dark:text-gray-400 flex items-center gap-1">
                <span className="animate-spin h-3 w-3 border-2 border-blue-500 border-t-transparent rounded-full"></span>
                {tx('common.syncing')}
              </span>
            )}
            <button
              onClick={() =>
                exportOrderInvoice(
                  order,
                  activeStore?.name || 'Store',
                  order.currency || 'USD'
                ).catch(() => showToast(tx('orders.pdfExportFailed'), 'error'))
              }
              className="btn btn-sm btn-secondary"
              title={tx('orders.exportInvoicePdf')}
            >
              <FileText className="w-4 h-4" />
              {tx('orders.invoice')}
            </button>
            <button
              onClick={() =>
                exportPackingSlip(order, activeStore?.name || 'Store').catch(() =>
                  showToast(tx('orders.pdfExportFailed'), 'error')
                )
              }
              className="btn btn-sm btn-secondary"
              title={tx('orders.exportPackingSlipPdf')}
            >
              <ClipboardList className="w-4 h-4" />
              {tx('orders.packingSlip')}
            </button>
            <span
              className={`px-3 py-1 rounded-full text-sm font-semibold ${getOrderStatusColor(order.status)}`}
            >
              {(order.status || 'pending').charAt(0).toUpperCase() +
                (order.status || 'pending').slice(1)}
            </span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Column - Main Content */}
        <div className="lg:col-span-2 space-y-6">
          <OrderItemsTable order={order} onOpenLightbox={openLightbox} onRefund={openRefund} />

          {/* Customer Note (from checkout) */}
          {order.customer_note && (
            <div className="card overflow-hidden transition-colors">
              <div className="px-6 py-4 border-b border-gray-200 dark:border-gray-700">
                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                  {tx('orders.customerNote')}
                </h2>
              </div>
              <div className="px-6 py-4">
                <p className="text-sm text-gray-700 dark:text-gray-300">{order.customer_note}</p>
              </div>
            </div>
          )}

          <OrderTrackingSection
            key={order.id}
            order={order}
            showToast={showToast}
            onSaved={() => {
              void fetchOrderFromApi(false);
              void notesHook.refreshNotes();
            }}
          />

          <OrderNotesSection
            notes={notesHook.notes}
            newNote={notesHook.newNote}
            isCustomerNote={notesHook.isCustomerNote}
            loadingNotes={notesHook.loadingNotes}
            savingNote={notesHook.savingNote}
            deletingNoteId={notesHook.deletingNoteId}
            onNewNoteChange={notesHook.setNewNote}
            onIsCustomerNoteChange={notesHook.setIsCustomerNote}
            onAddNote={notesHook.handleAddNote}
            onDeleteNote={notesHook.handleDeleteNote}
          />

          <PluginMetaPanel
            orderMeta={order.meta_data || []}
            shippingLines={order.shipping_lines || []}
            orderId={order.id}
            storeUrl={activeStore?.url}
            onOpenWpAdmin={handleOpenWpAdmin}
          />
        </div>

        {/* Right Column - Sidebar */}
        <OrderSidebar
          order={order}
          updatingStatus={updatingStatus}
          onStatusUpdate={handleStatusUpdate}
        />
      </div>

      <ToastContainer toasts={toasts} removeToast={removeToast} />

      <WpAdminModal
        isOpen={wpAdminUrl !== null}
        url={wpAdminUrl || ''}
        title={tx('orders.orderWpAdmin', order.id)}
        onClose={handleCloseWpAdmin}
      />

      {refundOpen && (
        <RefundModal
          order={order}
          refunds={priorRefunds}
          submitting={refunding}
          onCancel={() => setRefundOpen(false)}
          onSubmit={handleRefund}
        />
      )}

      {lightboxOpen && itemImages.length > 0 && (
        <ImageLightbox
          images={itemImages}
          initialIndex={lightboxIndex}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </div>
  );
}

export default OrderDetailPage;

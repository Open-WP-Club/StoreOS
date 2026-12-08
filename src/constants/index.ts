/**
 * Shared constants for StoreOS - Built for WooCommerce
 */

import type { Product, Order, Customer, Coupon, OrderStatus } from '../types';

// ============================================
// Empty Arrays (for stable React references)
// ============================================

/**
 * Empty arrays with stable references to prevent unnecessary re-renders.
 * Using these instead of inline [] ensures referential equality.
 */
export const EMPTY_ARRAY: never[] = [];
export const EMPTY_PRODUCTS: Product[] = [];
export const EMPTY_ORDERS: Order[] = [];
export const EMPTY_CUSTOMERS: Customer[] = [];
export const EMPTY_COUPONS: Coupon[] = [];

// ============================================
// Status Colors
// ============================================

/**
 * Order status to Tailwind CSS color class mapping
 */
const ORDER_STATUS_COLORS: Record<OrderStatus, string> = {
  pending: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300',
  processing: 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300',
  'on-hold': 'bg-gray-100 text-gray-800 dark:bg-gray-900/40 dark:text-gray-300',
  completed: 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300',
  cancelled: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  refunded: 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300',
  failed: 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-300',
  trash: 'bg-gray-100 text-gray-800 dark:bg-gray-900/40 dark:text-gray-300',
  'checkout-draft': 'bg-gray-100 text-gray-800 dark:bg-gray-900/40 dark:text-gray-300',
};

/**
 * Get the color class for an order status
 * @param status - The order status
 * @returns Tailwind CSS classes for the status badge
 */
export const getOrderStatusColor = (status: OrderStatus): string =>
  ORDER_STATUS_COLORS[status] || 'bg-gray-100 text-gray-800 dark:bg-gray-900/40 dark:text-gray-300';

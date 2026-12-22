# User guide

## Create WooCommerce REST API keys

1. In WordPress admin go to **WooCommerce > Settings > Advanced > REST API**.
2. Click **Add key**.
3. Description: anything (for example "StoreOS"); User: an admin user; Permissions: **Read/Write**.
4. Click **Generate API key** and copy the **Consumer key** (`ck_...`) and **Consumer secret** (`cs_...`). The secret is shown only once.

## First launch and adding stores

1. On first launch the Setup page asks for: **Store name**, **Store URL** (for example `https://yourstore.com`), **Consumer key**, **Consumer secret**.
2. **Add Store** tests the connection and saves the store.
3. More stores: **Settings**, fill the same form, **Add Store**. Switch stores with the dropdown in the header.

## Everyday use

**Orders**: filter by status, search by order ID, customer name or email, change status from the Actions column, open an order for details.

**Products**: grid view with search by name, SKU or ID; open a product to edit name, price, stock quantity and stock status, or delete it.

**Inventory**: filter by In stock, Low stock (threshold is configurable, default 5) or Out of stock; enter a new quantity and press Enter or Update. Low stock is highlighted yellow, out of stock red.

More (POS, analytics, coupons, taxes, customers, reports, backups, AI access): [FEATURES.md](FEATURES.md).

## Data caching

Data is cached in memory and in IndexedDB so pages open fast and cached data stays available offline. Lifetimes (source of truth: `CACHE_EXPIRY` in `src/constants/config.js`):

| Data                                 | Cache duration                                              |
| ------------------------------------ | ----------------------------------------------------------- |
| Products modified in the last 7 days | 30 minutes                                                  |
| Older products                       | 7 days                                                      |
| Recent orders (last 7 days)          | 15 minutes                                                  |
| Older orders                         | 7 days (completed orders are cached longer, up to 180 days) |
| Customers                            | 1 hour                                                      |
| Coupons                              | 2 hours                                                     |

The **Quick Sync** buttons in the header refresh orders, products or inventory on demand.

## Security notes

- Store credentials and the PIN hash are saved locally, encrypted with a key kept in the OS keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux). Without a working keychain the app does not start on encrypted data and does not fall back to plaintext.
- Requests to your stores go through a local proxy inside the app (WordPress rejects the app's own origin); API keys are not logged.
- Navigation is locked: only `https` links open, in the system browser; WP Admin also opens in the system browser.
- API traffic uses HTTPS (plain `http` only for `localhost` development stores). Consumer keys and secrets are never shown in the UI.
- The optional AI access (MCP) is off by default and local only: [MCP.md](MCP.md). Release hardening: [SECURITY_RELEASE.md](SECURITY_RELEASE.md).

## Troubleshooting

**Connection failed**: check the store URL (include `https://`), the consumer key and secret, that the WooCommerce REST API is enabled, and that the site has SSL.

**API errors**: check the key's permissions (Read/Write) and the WooCommerce version (3.0 or newer).

**App will not start**: for a downloaded build see [INSTALL.md](INSTALL.md) (macOS "damaged" message, SmartScreen). If a locked screen mentions undecryptable data, the OS keychain key is missing or changed; the data is never overwritten, restore from a backup. For a development checkout see [DEVELOPMENT.md](DEVELOPMENT.md).

**Stale or broken cache**: use Quick Sync, or in DevTools delete the `woocommerce-cache` IndexedDB database and reload.

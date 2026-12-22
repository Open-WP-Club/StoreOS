# StoreOS - Built for WooCommerce

A modern desktop application for managing multiple WooCommerce stores. Built with [Wails v3](https://v3.wails.io/) (a Go shell around the system web view) and React, this app provides a streamlined interface for managing orders, products, and inventory across multiple WooCommerce stores.

## Features

- **Multiple Store Support** - Connect and manage multiple WooCommerce stores from a single application
- **Orders Management** - View, search, filter, and update order statuses
- **Products Management** - Full CRUD operations for products with search and filtering
- **Inventory Management** - Monitor stock levels, update quantities, and track low-stock items
- **Dashboard** - Get an overview of your store's key metrics
- **Secure Authentication** - Store credentials are saved locally using WooCommerce REST API keys
- **Smart Caching** - Intelligent data caching system that reduces API calls and improves performance
- **Manual Sync** - Quick sync buttons in the header to manually refresh data when needed

## Data Caching

The application uses an intelligent caching system to minimize API calls and improve performance:

### Cache Strategy

All data is cached locally using IndexedDB for persistent storage and in-memory caching for fast access. The cache duration varies based on how frequently each data type changes:

| Data Type | Cache Duration | Reason |
|-----------|---------------|---------|
| **Products** | 1 hour | Products rarely change |
| **Inventory** | 30 minutes | Inventory levels change moderately |
| **Recent Orders** (last 7 days) | 15 minutes | Recent orders may be updated frequently |
| **Old Orders** (7+ days) | 7 days | Old orders almost never change |

### Split Order Caching

Orders are automatically split into two separate caches based on their age:
- **Recent orders** (created/modified in the last 7 days) are cached for 15 minutes
- **Old orders** (7+ days old) are cached for 7 days

This approach dramatically reduces unnecessary API calls for historical data while ensuring recent orders stay up-to-date.

### Manual Refresh

Use the "Quick Sync" buttons in the application header to manually refresh any data type:
- **Orders** - Clears both recent and old order caches
- **Products** - Refreshes product catalog
- **Inventory** - Updates stock levels

### Benefits

- ✅ Reduced server load and API usage
- ✅ Faster page loads and data access
- ✅ Works offline with cached data
- ✅ Automatic cache invalidation based on data age
- ✅ Manual control when fresh data is needed

## Screenshots

The application includes:
- Store setup page for adding WooCommerce store credentials
- Dashboard with key metrics and quick actions
- Orders page with filtering and status updates
- Products page with grid view and detailed editing
- Inventory page with stock level monitoring

## Prerequisites

Before you begin, ensure you have the following installed:
- [Node.js](https://nodejs.org/) (version 24 recommended; matches CI)
- [pnpm](https://pnpm.io/) (see `packageManager` in package.json)
- [Go](https://go.dev/) (version in `go.mod`) and a C toolchain: Xcode command line tools on macOS, WebView2 on Windows, GTK 4 + WebKitGTK 6 (or GTK 3 with `-tags gtk3`) on Linux

## Installation

1. Clone this repository:
```bash
git clone <repository-url>
cd StoreOS
```

2. Install dependencies:
```bash
pnpm install
```

## Development

```bash
pnpm run dev            # Vite dev server on :5173 + the Go app loading it (macOS: scripts/wails.sh)
pnpm run build          # vite build -> dist/ (what Go embeds)
pnpm run wails:build    # macOS .app in bin/
pnpm run wails:package  # release packaging per OS, see docs/WAILS_RELEASE.md
```

The page hot-reloads in `pnpm run dev`; Go changes need a restart. `go` commands need `dist/` to exist (`pnpm run build` once).
Without Go, `pnpm exec vite` serves the web app in a browser (no native features: files, printing, keychain are missing).

Upgrading from the Electron version (1.x)? Its data cannot be read by this app: see [docs/UPGRADE_FROM_ELECTRON.md](docs/UPGRADE_FROM_ELECTRON.md).

## Setting Up WooCommerce API Access

Before you can connect your WooCommerce store, you need to generate API credentials:

1. Log in to your WooCommerce admin panel
2. Navigate to **WooCommerce → Settings → Advanced → REST API**
3. Click **Add key**
4. Fill in the details:
   - Description: "Desktop Manager" (or any name you prefer)
   - User: Select your admin user
   - Permissions: Select **Read/Write**
5. Click **Generate API key**
6. Copy both the **Consumer Key** and **Consumer Secret** (you won't be able to see the secret again!)

## Using the Application

### First Launch

1. When you first launch the app, you'll see the Setup page
2. Fill in your store details:
   - **Store Name**: A friendly name for your store (e.g., "My Main Store")
   - **Store URL**: Your WooCommerce store URL (e.g., https://yourstore.com)
   - **Consumer Key**: The key you generated (starts with `ck_`)
   - **Consumer Secret**: The secret you generated (starts with `cs_`)
3. Click **Add Store** to test the connection and save

### Adding Multiple Stores

1. Navigate to the **Settings** tab
2. Fill in the form with your additional store's credentials
3. Click **Add Store**
4. Switch between stores using the dropdown in the header

### Managing Orders

- **View Orders**: Click on the Orders tab to see all orders
- **Filter Orders**: Use the status dropdown to filter by order status
- **Search Orders**: Search by order ID, customer name, or email
- **Update Status**: Use the dropdown in the Actions column to change order status
- **View Details**: Click the "View" button to see full order details

### Managing Products

- **View Products**: Click on the Products tab to see all products in a grid
- **Search Products**: Use the search bar to find products by name, SKU, or ID
- **Edit Product**: Click on a product card, then click "Edit Product"
- **Update Details**: Modify name, price, stock quantity, and stock status
- **Delete Product**: Click "Delete" in the product details modal

### Managing Inventory

- **View Stock Levels**: See all products with their current stock levels
- **Filter Products**: Filter by "In Stock", "Low Stock (≤5)", or "Out of Stock"
- **Update Stock**: Enter a new quantity and click "Update" or press Enter
- **Monitor Low Stock**: Products with low stock are highlighted in yellow
- **Track Out of Stock**: Out of stock products are highlighted in red

## Technology Stack

- **Wails v3** (Go) - desktop shell: window, menu, native dialogs, keychain, printing, updater, store proxy
- **React** (with React Compiler) + **TypeScript** - UI
- **Vite** - build tool and dev server (`vite.config.ts`; the build in `dist/` is embedded in the Go binary)
- **Vitest** / **Playwright** (Chromium, fake bridge) / **go test** - unit, e2e and Go tests
- **Tailwind CSS**, **Zustand**, **React Router** (HashRouter), **WooCommerce REST API**

## Project Structure

```
StoreOS/
├── main.go, menu.go, notify.go, secure.go, files.go, printing.go, fiscal.go, updater*.go
│                       # Go app: bound `App` service (the page calls it), window, menu
├── proxy.go, guard.go, links.go, nav*.go, navguard*.go, navpolicy.go
│                       # store proxy (/__store), runtime-call guard, navigation guard (only https links leave the app)
├── internal/           # secure (OS keychain), files (reports/backups), printing (80 mm receipts, labels),
│                       # fiscal (Datecs FP over serial), winwv2 (WebView2 glue)
├── src/
│   ├── platform/      # wails.ts: installs window.electronAPI over Go calls; storeProxy.ts
│   ├── components/ pages/ services/woocommerce/ stores/ hooks/ utils/ types/ constants/ contexts/
│   ├── App.tsx, main.tsx, index.css
├── e2e/               # Playwright: web build in Chromium + fakeBridge.ts + mockWoo.ts
├── integration/       # tests against a real WooCommerce in Docker (docker/woocommerce)
├── build/             # per-OS packaging inputs (Info.plist, NSIS, nfpm, AppImage)
├── scripts/           # wails.sh (dev/build, macOS), package.sh (release packaging)
├── docs/              # TESTING, MANUAL_TEST, SECURITY_RELEASE, WAILS_RELEASE, UPGRADE_FROM_ELECTRON
├── vite.config.ts, vitest.config.ts, eslint.config.js, tsconfig.json, go.mod, package.json
```

The page talks to Go through `window.electronAPI`. The name is left over from the Electron app and kept for now; the
object is built in `src/platform/wails.ts` (and faked in `e2e/fakeBridge.ts`).

## Security Notes

- Store credentials and the PIN hash are saved locally, encrypted with a key kept in the OS keychain (macOS Keychain,
  Windows Credential Manager, Secret Service on Linux). Without a working keychain the app does not start on
  encrypted data and does not fall back to plaintext.
- Requests to your stores go through a local proxy in the app (WordPress rejects the app's own origin); API keys are not logged.
- Navigation is locked: only `https` links open, in the system browser; WP Admin opens in an isolated window.
- All API communications use HTTPS (plain `http` only for `localhost` development stores)
- Consumer keys and secrets are never exposed in the UI
- The application runs locally on your machine

## Troubleshooting

### Connection Failed

If you get a "Connection failed" error:
1. Verify your store URL is correct (include https://)
2. Check that your Consumer Key and Secret are correct
3. Ensure your WooCommerce REST API is enabled
4. Check if your site has SSL (WooCommerce API requires HTTPS)

### API Errors

If you encounter API errors:
1. Verify the API user has the correct permissions
2. Check your WooCommerce version (requires WooCommerce 3.0+)
3. Look at the browser console for detailed error messages

### Application Won't Start

If the application won't launch:
1. Make sure all dependencies are installed: `pnpm install`
2. Try clearing node_modules and reinstalling: `rm -rf node_modules && pnpm install`
3. Check that port 5173 is available (`pnpm run dev`) and that `dist/` exists (`pnpm run build`)

### macOS: “App is damaged and can't be opened”

macOS may quarantine unsigned applications downloaded from the internet. If you downloaded StoreOS from a trusted source, move it to Applications and run:

```bash
xattr -dr com.apple.quarantine "/Applications/StoreOS - Built for WooCommerce.app"
```

Then open the application again.

## Contributing

Contributions are welcome! Please feel free to submit a Pull Request.

## License

MIT

## Icon Attribution

Store icon by [SVG Repo](https://www.svgrepo.com/).

## Support

For issues and questions, please open an issue on the GitHub repository.

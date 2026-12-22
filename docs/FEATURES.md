# Features

- **Multi-store**: connect many WooCommerce stores, switch from the header, compare stores side by side, copy products and coupons between stores (categories are recreated).
- **Orders**: search and filter, status updates (single and bulk), notes and note templates, partial refunds, shipment tracking and bulk "mark shipped", CSV export. Orders are export-only on purpose (no order import).
- **Products**: CRUD, bulk edit, variations, attributes, categories, CSV product import, SKU-based lookup.
- **Inventory**: stock levels, low-stock detection and notifications, reorder report export.
- **Customers**: list and search, CSV export, and CSV import (matches by lowercase email, empty cells never clear a value, dry run first, creating new customers is an opt-in; up to 2 MB / 5,000 rows). Column changes: [CSV_EXPORT_CHANGES.md](CSV_EXPORT_CHANGES.md).
- **Coupons, tax rates, product reviews, activity log, store health**.
- **Point of sale**: cart and checkout, barcode scanner support (scanner settings, SKU lookup incl. variations), 80 mm receipt printing with optional cash-drawer kick, daily report, Datecs fiscal printer over serial, offline sales that sync when the connection returns.
- **Dashboard insights**: computed from cached data (no extra API calls), next to the key metrics and top products.
- **Analytics**: sales, orders, products, customers, financial, geographic and KPI pages with PDF/CSV export.
- **Scheduled reports and scheduled encrypted backups**: files are written by the Go side to a folder you pick in a native dialog; the backup passphrase is kept in memory only.
- **Offline mutation queue**: edits made offline replay on reconnect without creating duplicates; refunds are never queued (double-refund risk).
- **Integrations**: webhooks and payment gateway management.
- **Smart caching and progressive loading**: IndexedDB persistence, per-resource TTLs, delta sync ([USER_GUIDE.md](USER_GUIDE.md#data-caching)).
- **Global search and keyboard navigation**: command palette and quick switcher.
- **Security**: credentials encrypted with a key in the OS keychain, PIN lock, locked-down navigation ([USER_GUIDE.md](USER_GUIDE.md#security-notes)).
- **AI access (MCP)**: opt-in local MCP server so an AI assistant on the same computer can read store data and propose changes that you approve one by one. Off by default, `127.0.0.1` only: [MCP.md](MCP.md).
- **Languages and themes**: light and dark theme, language settings.

Performance and accessibility notes: [PERFORMANCE_A11Y.md](PERFORMANCE_A11Y.md).

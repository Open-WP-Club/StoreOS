# StoreOS - Built for WooCommerce

[![CI](https://github.com/Open-WP-Club/StoreOS/actions/workflows/ci.yml/badge.svg)](https://github.com/Open-WP-Club/StoreOS/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A WooCommerce desktop app for multi-store management, POS, orders, inventory and analytics.** Built with Go ([Wails v3](https://v3.wails.io/)) and React for macOS, Windows and Linux.

## Features

- Multi-store management from one window: orders, products, inventory, customers, coupons, taxes, reviews
- Point of sale with barcode scanner support, receipt printing and offline sales
- Analytics and a dashboard with insights computed from cached data
- Customer CSV import and export, order and product CSV tools, scheduled reports and encrypted backups
- Offline mutation queue and smart caching: fast, and usable when the connection drops
- Opt-in local MCP server so AI assistants (Claude Desktop, Claude Code, any MCP client) can read store data and propose changes you approve one by one
- Credentials encrypted with a key in the OS keychain; talks to your stores through WooCommerce REST API keys

Full list: [docs/FEATURES.md](docs/FEATURES.md).

## Download

Get the installer for macOS, Windows or Linux from the [latest release](https://github.com/Open-WP-Club/StoreOS/releases/latest). Builds are not signed yet, so the first open needs an extra step (macOS quarantine, Windows SmartScreen): see [docs/INSTALL.md](docs/INSTALL.md).

## Quick start

1. In WordPress go to **WooCommerce > Settings > Advanced > REST API > Add key** with **Read/Write** permission.
2. Open StoreOS, enter the store name, URL, consumer key (`ck_...`) and consumer secret (`cs_...`), then **Add Store**.

More in the [user guide](docs/USER_GUIDE.md).

## Development

```bash
pnpm install
pnpm run build   # once: Go embeds dist/
pnpm run dev     # Vite + the Go app
pnpm run test && pnpm run lint && pnpm run typecheck
go vet ./... && go test -race ./...
```

Needs Node 24, pnpm and Go. Details: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md).

## Documentation

| Doc | What it covers |
|---|---|
| [docs/USER_GUIDE.md](docs/USER_GUIDE.md) | API keys, adding stores, daily use, caching, security notes, troubleshooting |
| [docs/FEATURES.md](docs/FEATURES.md) | Complete feature list |
| [docs/INSTALL.md](docs/INSTALL.md) | Downloads, first open of unsigned builds, updates |
| [docs/UPGRADE_FROM_ELECTRON.md](docs/UPGRADE_FROM_ELECTRON.md) | Moving from the Electron 1.x app |
| [docs/MCP.md](docs/MCP.md) | AI access (MCP): setup, tools, threat model |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | Setup, scripts, stack, project structure |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Wails design and decisions |
| [docs/TESTING.md](docs/TESTING.md) | Unit, e2e and real-WooCommerce tests |
| [docs/MANUAL_TEST.md](docs/MANUAL_TEST.md) | Manual test checklist (hardware, printing) |
| [docs/WAILS_RELEASE.md](docs/WAILS_RELEASE.md) | Packaging, release assets, signing status |
| [docs/RELEASE_NOTES_TEMPLATE.md](docs/RELEASE_NOTES_TEMPLATE.md) | Release notes template |
| [docs/SECURITY_RELEASE.md](docs/SECURITY_RELEASE.md) | Release hardening checklist |
| [docs/CSV_EXPORT_CHANGES.md](docs/CSV_EXPORT_CHANGES.md) | Order and customer CSV column changes |
| [docs/PERFORMANCE_A11Y.md](docs/PERFORMANCE_A11Y.md) | Performance and accessibility audit |
| [CLAUDE.md](CLAUDE.md) | Conventions for AI assistants working on the code |

## Contributing and support

Pull requests are welcome, see [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#contributing). Security-sensitive changes: [docs/SECURITY_RELEASE.md](docs/SECURITY_RELEASE.md) and the threat model in [docs/MCP.md](docs/MCP.md). Questions and bugs: open an [issue](https://github.com/Open-WP-Club/StoreOS/issues).

## License

[MIT](LICENSE). Store icon by [SVG Repo](https://www.svgrepo.com/).

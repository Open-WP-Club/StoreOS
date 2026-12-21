# Wails spike — резултати

## Task 1: Toolchain и CORS (2026-12-21)

**CORS: go-proxy**

### Версии
- macOS 27.3 (arm64), Xcode Command Line Tools
- Go 1.27.5 (`brew install go`)
- Wails CLI v3.1.0 (`go install github.com/wailsapp/wails/v3/cmd/wails3@latest`), в `~/go/bin` (не е в PATH)
- `wails3 doctor`: "Your system is ready for Wails development!"

### Метод
Пакетиран `.app` (`go build -tags production`, ad-hoc подпис) с WKWebView прави `fetch` към `http://localhost:8889`.

**Не е тестван истински WooCommerce.** Docker не стартира: дискът му е настроен на `/Volumes/EXTERNAL/docker/DockerDesktop`, а томът не е монтиран. Вместо него: Go сървър, който повтаря `rest_send_cors_headers`, `WP_REST_Server::serve_request` и `esc_url` от WordPress master (7.3-alpha). `/ctl/` е контрола, която връща подадения `Origin` без филтриране.

### Резултат
`location.origin` = `wails://localhost`; сървърът получава `Origin: wails://localhost`.

| Заявка от webview | WordPress поведение | Контрола `/ctl/` |
|---|---|---|
| GET + Basic auth (preflight) | `TypeError: Load failed` (OPTIONS 200, GET не се праща) | 200 |
| GET с ключове в query (без preflight) | `TypeError: Load failed` (401 стига до сървъра, JS не го вижда) | 401, четимо |
| PUT JSON (preflight) | `TypeError: Load failed` (PUT не се праща) | 200 |
| Go метод с `net/http` | 200, `X-WP-Total: 1` (без `Origin`) | — |

Response headers към preflight-а (WordPress поведение):

```
Access-Control-Allow-Origin:            <- празен
Access-Control-Allow-Methods: OPTIONS, GET, POST, PUT, PATCH, DELETE
Access-Control-Allow-Headers: Authorization, X-WP-Nonce, Content-Disposition, Content-MD5, Content-Type
Access-Control-Allow-Credentials: true
Access-Control-Expose-Headers: X-WP-Total, X-WP-TotalPages, Link
Vary: Origin
```

### Причина
`rest_send_cors_headers` прекарва `Origin` през `sanitize_url()`. `wails` не е в `wp_allowed_protocols()`, затова `esc_url()` връща празен низ. Засяга всеки стандартен WordPress магазин на macOS и Linux (`wails://localhost`). На Windows origin-ът е `http://wails.localhost` (по сорса на Wails, не е тестван), който WordPress би приел; един общ път през Go е по-прост.

### За Task 6
- През Go трябва да минат всички заявки към магазина, вкл. `src/utils/storeLogo.ts` (`/wp-json/`).
- `@woocommerce/woocommerce-rest-api` праща при https ключовете в query (`queryStringAuth: true`), при http - OAuth параметри.
- Go методът трябва да върне и `x-wp-total` / `x-wp-totalpages` (малки букви, така ги чете `paginatedFetch`).

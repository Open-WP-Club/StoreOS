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

## Task 2: Печат и IndexedDB (2026-12-21)

### Какво дава Wails v3.1.0
Пътищата са спрямо `~/go/pkg/mod/github.com/wailsapp/wails/v3@v3.1.0/`.

- Няма списък с принтери и няма тих печат на HTML с избран принтер.
- Има само печат на текущия прозорец: `pkg/application/webview_window.go:1753` (`Window.Print()`).
  - macOS: `webview_window_darwin.go:1076-1110`, винаги с диалог (`showsPrintPanel = YES`), landscape, 30pt полета.
  - Linux `webview_window_linux.go:568` и Windows `webview_window_windows.go:346`: `window.print()`.
- Windows: `ICoreWebView2_16.Print` и `PutPrinterName` ги има, но в `internal/webview2` (не може да се import-не); прозорецът не дава своя `ICoreWebView2`.

### Решение
Електрон API-то остава (HTML + принтер + чекмедже); `receipt.ts` не се пипа.

**PRINT: macOS = скрит собствен `WKWebView` (cgo) + `NSPrintOperation` без панел**
- Проверено в пакетиран Wails app, два пъти, към PDF (`NSPrintSaveJob`): 1 страница 80 mm, кирилицата е наред и се извлича с `pdftotext`, скриптът в HTML не се изпълни (`allowsContentJavaScript = NO`).
- Ползвай `runOperationModalForWindow:` (по коментара в сорса на Wails `runOperation` не работи с WKWebView) и `op.view.frame = web.bounds`. Прозорецът е извън екрана; callback-ът идва на main thread, Go чака със semaphore с timeout.
- Списък: `lpstat -e` (не `-p`, изходът му е локализиран) или `[NSPrinter printerNames]`. Чекмедже: `lp -d <принтер> -o raw`, както сега.

**PRINT: Linux = скрит `WebKitWebView` + `webkit_print_operation_print` с `gtk_print_settings_set_printer`** — НЕ Е ПРОБВАНО
- Wails има GTK4 и GTK3 build (`linux_cgo.c`, `linux_cgo_gtk3.go`); кодът трябва да следва същия. Списък `lpstat -e`, чекмедже `lp -o raw`.

**PRINT: Windows = собствен скрит WebView2 (`github.com/wailsapp/go-webview2`) + `ICoreWebView2_16.Print` с `PrinterName`** — НЕ Е ПРОБВАНО
- Най-рисковият път: COM host прозорец и message loop се пишат ръчно. Чекмедже: `winRawPrint` PowerShell, както сега. Списък: PowerShell `Get-Printer`.

### Непроверено
- Няма нито един инсталиран принтер (`lpstat -p`: "No destinations added"): печат към истински принтер, избор по име, хартия/полета на термичен драйвер, чекмедже.
- Дълга бележка: PDF пробата беше с фиксирана хартия 80×211 mm; странициране не е пробвано.
- Лого от https и timeout при бавна картинка (Electron чака до 2 s).
- Варианти (б) PDF + `lp -d` и (в) системен диалог не са пробвани, защото (а) мина на macOS.
- `window.print()` (`useReportExport.ts:64`) на macOS: по сорса Wails не го обвързва, а WKWebView сам не го изпълнява; не е пускано. Task 10 да го провери и при нужда да вика `Window.Print()`.

### IndexedDB
Пакетиран app (`wails://localhost`): 5 000 записа (~500 байта + кирилица) записани, app-ът спрян и пуснат отново, прочетени 5 000, 0 разминавания. `localStorage` също оцелява.
`navigator.storage.persisted()` = `false`: WebKit не гарантира, че няма да изчисти данните; дългосрочно задържане не е проверено.

# Wails Migration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Electron се заменя с Wails v3 (Go). React/TypeScript UI-ят остава.

**Architecture:** Go приема ролята на `electron/`. Нов `src/platform/wails.ts` попълва `window.electronAPI` със същата форма като `electron/preload.js`, така че страниците и компонентите не се пипат. Electron остава работещ до последната задача.

**Tech Stack:** Go 1.26+, Wails v3 (≥3.1), Vite 8, React 19, `github.com/zalando/go-keyring`, `go.bug.st/serial`.

**Spec:** няма отделен документ; спецификацията е сегашното поведение на `electron/` и тестовете му в `electron/__tests__/`.

## Global Constraints

- Работа в клон `wails`, не в `main`. Electron билдът остава зелен до Task 18.
- Формата на `window.electronAPI` (`src/types/electron.d.ts`) не се променя.
- Пътища към папки идват само от native диалог; renderer-ът подава само име на файл.
- Regex-ите и лимитите за файлове, нотификации, бележки и фискални данни се пренасят буквално от JS.
- Go тестовете са порт на съответните vitest тестове, със същите входове и очаквания.
- Никакви истински WooCommerce ключове в тестове.

## Review Focus

1. Преминаване от Electron версията: магазините, ключовете и настройките не се виждат в новия app. Очаква се импорт от backup, не тихо празен app.
2. Неизпратени офлайн операции и POS продажби в стария app: потребителят трябва да бъде предупреден да ги синхронизира преди смяната.
3. Отказан или заключен Keychain: ясна грешка, без презаписване на криптираните данни с празни.
4. Два бързи записа на настройки: на диска остава последният.
5. Windows без WebView2: инсталаторът го инсталира.

## Решения, които променят поведение

- **WP Admin** се отваря в системния браузър вместо в изолиран прозорец (без Go bindings към чужди страници).
- **e2e** (Playwright срещу пакетиран Electron) не може да управлява WKWebView. Минава към Chromium срещу `vite preview` с фалшив bridge; пакетираният app се проверява ръчно.
- **Старите криптирани данни** не се четат от Go. Преходът е през backup с парола.

---

### Task 1: Toolchain и CORS проба

**Files:** Create: `docs/superpowers/plans/wails-spike-results.md`; временен код в `spike/` (не се commit-ва)

- [ ] **Step 1:** `brew install go`; `go install github.com/wailsapp/wails/v3/cmd/wails3@latest`; `wails3 doctor`. Запиши версиите.
- [ ] **Step 2:** Пакетиран (не dev) Wails app прави `GET /wp-json/wc/v3/orders` с Basic auth (cross-origin, с preflight). Сървър: `pnpm run woo:up`, ако Docker работи; иначе малък Go сървър, който повтаря `rest_send_cors_headers` на WordPress (вземи кода от WordPress, не по памет). Запиши `Origin`, статуса и response header-ите.
- [ ] **Step 3:** Ако пада: провери, че заявка през Go метод с `net/http` минава.
- [ ] **Step 4:** Запиши решение `CORS: direct` или `CORS: go-proxy` в results файла. Commit на results файла.

### Task 2: Проба за печат и IndexedDB

**Files:** Modify: `docs/superpowers/plans/wails-spike-results.md`; временен код в `spike/`

- [ ] **Step 1:** Прочети сорса на инсталирания Wails v3: има ли списък с принтери и тих печат на HTML с избран принтер? Запиши файл:ред.
- [ ] **Step 2:** Ако няма: пробвай (а) скрит прозорец + native печат, (б) PDF с кирилица от renderer-а + `lp -d`, (в) системен диалог. Без истински принтер провери с `lpstat -p` и запиши кое остава непроверено.
- [ ] **Step 3:** Пакетиран app записва 5 000 IndexedDB записа, рестартира и ги чете.
- [ ] **Step 4:** Запиши решение `PRINT: <път>` за macOS, Linux и Windows. Изтрий `spike/`. Commit.

### Task 3: Самостоятелен web build

**Files:** Create: `vite.config.ts`

- [ ] **Step 1:** Пренеси `renderer` секцията от `electron.vite.config.ts` (cspPlugin, `__APP_VERSION__`, alias-и, node polyfills, chunk-ове). `cspPlugin` да се импортва и от двата конфига, без копие.
- [ ] **Step 2:** `pnpm exec vite build` прави `dist/index.html`; `pnpm run build` (Electron) остава зелен; `pnpm test` PASS. Commit.

### Task 4: Wails скелет

**Files:** Create: `go.mod`, `main.go`, `menu.go`, `links.go`, `links_test.go`, build assets от `wails3 init`; Modify: `.gitignore`, `package.json` (скриптове `wails:dev`, `wails:build`)

**Interfaces:** Produces: Go тип `App` (bind-ван service), към който следващите задачи добавят услуги.

- [ ] **Step 1:** Go тест: `allowedExternal(url)` приема само `https:`; `file:`, `javascript:`, `http://evil.example` се отхвърлят.
- [ ] **Step 2:** Прозорец 1400×900 със заглавие от `package.json > build.productName`, сервира `dist/`; меню като `createMenu()` в `electron/main.js`; навигация извън app-а е забранена, външните `https:` линкове отиват в браузъра.
- [ ] **Step 3:** `go test ./...` PASS; `wails:build` прави .app, който стартира и показва UI. Commit.

### Task 5: Bridge, clear cache, нотификации, WP Admin

**Files:** Create: `src/platform/wails.ts`, `src/platform/__tests__/wails.test.ts`, `notify.go`, `notify_test.go`; Modify: `src/main.tsx`

**Interfaces:** Produces: `installWailsBridge(): void` в `src/platform/wails.ts`; `window.electronAPI` със формата от `src/types/electron.d.ts`.

- [ ] **Step 1:** TS тест: извън Wails `window.electronAPI` остава `undefined`; под Wails (mock runtime) `onClearCache(cb)` връща unsubscribe и `cb` не се вика след него.
- [ ] **Step 2:** Go тест с входовете от `electron/__tests__/ipcValidation.test.js`.
- [ ] **Step 3:** Нотификации (клик → `notification-clicked` с `route`), `openWpAdmin` (`https:` или `http://localhost` → системен браузър), меню Clear Cache → `clear-cache`.
- [ ] **Step 4:** Още неимплементирани части от API не се добавят в обекта (UI-ят вече проверява за липса).
- [ ] **Step 5:** `pnpm test`, `typecheck`, `go test ./...` PASS. Commit.
- [ ] **Step 6:** Зареди Wails JS runtime-а в app-а – без него Go събитията (`clear-cache`, `notification-clicked`) не стигат до UI.
- [ ] **Step 7:** `Browser.OpenURL` от JS runtime-а приема и `http`/custom схеми – външни линкове минават само през `allowedExternal`.

### Task 6: Go HTTP proxy (CORS: go-proxy)

**Files:** Create: `proxy.go`, `proxy_test.go`, `src/platform/storeProxy.ts` + тест; Modify: `main.go`, `src/services/woocommerce/base.ts`

- [ ] **Step 1:** Предпочитан път: `AssetOptions.Middleware` обслужва same-origin `/__store/...` и препраща с `httputil.ReverseProxy`. Първо докажи в пакетиран app, че `Authorization`, `PUT`/`POST` тела (вкл. кирилица) и response header-ите за пагинация минават непокътнати. Ако не – bind-ван Go метод + axios adapter.
- [ ] **Step 2:** Go тестове: само `https:` и `http://localhost`/`127.0.0.1`; redirect към друг host не носи `Authorization`; non-2xx връща статус и тяло.
- [ ] **Step 3:** TS тестове: под Wails заявките минават през proxy-то, извън Wails са непроменени; 401 се разпознава от `isInvalidCredentials`. HTTP (localhost) магазини: библиотеката подписва OAuth с подадения URL, затова там Basic auth или подпис срещу истинския URL.
- [ ] **Step 4:** Покрий всички заявки към магазина (grep, вкл. `storeLogo.ts`). Тестовете PASS. Commit.

### Task 7: Secure storage в Go

**Files:** Create: `internal/secure/secure.go`, `secure_test.go`

**Interfaces:** Produces: `Encrypt(plain string) (string, error)`, `Decrypt(b64 string) (string, error)`.

- [ ] **Step 1:** Тестове с `keyring.MockInit()`: round-trip на кирилица; подправен ciphertext → грешка; липсващ keychain → грешка, не нов ключ върху стар.
- [ ] **Step 2:** AES-GCM, 32-байтов ключ в OS keychain (`github.com/zalando/go-keyring`). Bind към app-а.
- [ ] **Step 3:** `go test ./internal/secure` PASS. Commit.

### Task 8: Secure storage в renderer-а

**Files:** Modify: `src/utils/secureStorage.ts`, `src/main.tsx`, `src/platform/wails.ts`; тестове в `src/utils/__tests__/secureStorage.test.ts`

**Interfaces:** Consumes: Task 7 `Encrypt`/`Decrypt`. Produces: `initSecureStorage(): Promise<void>`.

- [ ] **Step 1:** Преди `App` да се зареди, `initSecureStorage()` декриптира всички `enc:v1:` стойности в `Map`; `getItem` чете от нея; `setItem` обновява нея веднага и записва криптирано по ред за всеки ключ. `main.tsx` прави `await initSecureStorage()` и после `import('./App')`.
- [ ] **Step 2:** Тестове: два записа с разменени по време отговори → в `localStorage` остава вторият; `getItem` веднага след `setItem` връща новото; неуспешен decrypt не трие и не презаписва стойността и показва ясна грешка.
- [ ] **Step 3:** Електрон пътят остава синхронен и старите тестове зелени. Commit.

### Task 9: Отчети и backup-и

**Files:** Create: `internal/files/files.go`, `files_test.go`; Modify: `src/platform/wails.ts`

**Interfaces:** Produces: `window.electronAPI.reports` и `.backups`.

- [ ] **Step 1:** Порт на `reportFiles.test.js` и `backupFiles.test.js`, плюс: неуспешен запис не трие стар backup; backup файлът е с права `0600`.
- [ ] **Step 2:** Поведение и форма на резултатите като `electron/main.js:242-406`; папката се избира само с native диалог. PDF байтовете минават като base64.
- [ ] **Step 3:** `go test ./...` и `pnpm test` PASS. Commit.
- [ ] **Step 4:** Blob свалянията вероятно не работят в WKWebView: CSV/PDF експорт и ръчен backup. Под Wails `downloadBlob` (`csvExport.ts`) и `jsPDF.save` да минават през native „Save as“ диалог. Първо възпроизведи, после тест.

### Task 10: Печат и чекмедже

**Files:** Create: `internal/printing/` (+ тестове); Modify: `src/platform/wails.ts`

**Interfaces:** Produces: `window.electronAPI.getPrinters` и `.receipt`.

- [ ] **Step 1:** Имплементирай пътя `PRINT:` от results файла; API като `electron/main.js:281-353`.
- [ ] **Step 2:** Тестове: непознат принтер → `unknown printer`; HTML над 200 KB → `invalid receipt`; чекмеджето праща точно `1B 70 00 19 FA`; порт на `winRawPrint.test.js`. PowerShell скриптът се копира буквално; принтер и байтове само през env.
- [ ] **Step 3:** Провери `window.print()` от `useReportExport.ts` и печата на етикети под Wails. Commit.

**От прегледа на пробата (задължително):**

- Без избран принтер → системният диалог (на macOS `showsPrintPanel = YES`); чекмеджето се отваря само при избран принтер и успешен печат.
- Същият `receipt.print` печата и етикети (`LabelPrintModal.tsx`, `barcodeLabel.ts:116`) – `@page` размерът и дължината на бележката трябва да стигнат до native настройките; не хардкодвай 80mm.
- На трите ОС: без JS в страницата, без навигация и нови прозорци, изчакване до ~2 s, без фон, нулеви полета, прозорецът се унищожава.
- Windows: провери `go-webview2` v1.0.23+ (`edge.NewChromium().Embed`, `ICoreWebView2_16.Print`), преди да пишеш COM на ръка.
- [ ] **Step 5:** Навигационният пазач (`nav_darwin.m`) е за целия клас прозорци и ще блокира скрития печатен прозорец. Изключение по `windowId`; изключеният прозорец не трябва да достига runtime-а.

### Task 11: Фискален протокол

**Files:** Create: `internal/fiscal/protocol.go`, `protocol_test.go`

- [ ] **Step 1:** Порт на тестовете за кадри и отговори от `electron/__tests__/fiscal.test.js`, със същите байтове, вкл. кодировката на кирилицата.
- [ ] **Step 2:** Порт на `electron/fiscalProtocol.js`. `go test ./internal/fiscal` PASS. Commit.

### Task 12: Фискален драйвер

**Files:** Create: `internal/fiscal/driver.go`, `bindings.go`, тестове; Modify: `src/platform/wails.ts`

**Interfaces:** Consumes: Task 11. Produces: `window.electronAPI.fiscal`.

- [ ] **Step 1:** Порт на драйвер и validation тестовете: NAK → до 3 повторения; SYN удължава таймера; провален close → `ambiguous: true`; само една операция едновременно.
- [ ] **Step 2:** Сериен порт с `go.bug.st/serial`; `validateConfig`/`validateSale` както в `fiscal.js`.
- [ ] **Step 3:** Тестовете PASS. Commit.

### Task 13: Updater

**Files:** Create: `updater.go`, `updater_test.go`; Modify: `src/platform/wails.ts`

**Interfaces:** Produces: `window.electronAPI.updater`.

- [ ] **Step 1:** Тестове: `download` при статус различен от `available` и `install` при различен от `downloaded` не правят нищо; `STOREOS_DISABLE_UPDATER=1` → `disabled`.
- [ ] **Step 2:** GitHub Releases доставчикът на Wails (repo `Open-WP-Club/StoreOS`); статуси като `electron/main.js:453-503`; нищо не се тегли без клик.
- [ ] **Step 3:** Тестовете PASS. Commit.

### Task 14: Пакетиране

**Files:** Modify: build assets на Wails, `package.json`

- [ ] **Step 1:** macOS .app/dmg/zip (arm64, x64) с икона и `appId` `com.storeos.desktop`; ad-hoc подпис; Windows NSIS с WebView2 bootstrapper; Linux AppImage/deb.
- [ ] **Step 2:** Локално: macOS билдовете се правят и стартират. Каквото не може да се построи тук, се описва в отчета. Commit.

### Task 15: CI и release

**Files:** Modify: `.github/workflows/ci.yml`, `release.yml`

- [ ] **Step 1:** CI: `go vet`, `go test ./...`, Wails билд за трите ОС. Release: артефакти и файловете, които updater-ът от Task 13 очаква.
- [ ] **Step 2:** Workflow-ите са зелени в PR-а (`gh pr checks`); release не се пуска. Commit.
- [ ] **Step 3:** Release публикува `SHA256SUMS` до артефактите – без него updater-ът от Task 13 отказва всяко обновяване. Подписан манифест остава за момента, в който има подписване.

### Task 16: e2e в Chromium

**Files:** Create: `e2e/fakeBridge.ts`; Modify: `e2e/*`

- [ ] **Step 1:** Playwright срещу `vite preview` с `fakeBridge.ts`, който попълва `window.electronAPI`.
- [ ] **Step 2:** Всички сценарии минават; тези за Electron поведение (`security`, `csp`) стават Go тестове или редове в `docs/MANUAL_TEST.md`. Commit.

### Task 17: Преход на потребителите

**Files:** Modify: `src/utils/backup.ts` (ако трябва), `docs/MANUAL_TEST.md`, `docs/SECURITY_RELEASE.md`

- [ ] **Step 1:** Тест: backup export с парола → импорт в празен app връща магазини с ключове и настройки.
- [ ] **Step 2:** Опиши преминаването: синхронизирай офлайн опашката и POS продажбите, export, инсталирай, import. Ако app-ът не предупреждава за неизпратени операции при export, добави предупреждение с тест. Commit.

### Task 18: Махане на Electron

**Files:** Delete: `electron/`, `electron.vite.config.ts`, `scripts/adhocSign.cjs`; Modify: `package.json`, `eslint.config.js`, `vitest.config.ts`, `CLAUDE.md`, `README.md`

- [ ] **Step 1:** Изтрий Electron файлове, зависимости и `build` секцията; версията за Vite конфига остава в `package.json`.
- [ ] **Step 2:** `pnpm test && pnpm run lint && pnpm run typecheck && go test ./...` PASS; `wails:build` стартира. `grep -ri electron src` намира само `electronAPI`. Commit.

### Task 19: Навигационен пазач за Windows и Linux (изпълнява се преди Task 14)

**Files:** Create: `nav_windows.go`, `nav_linux.go` (+ `.c`); Delete: `nav_other.go`

- [ ] **Step 1:** WebView2 `NavigationStarting` + `NewWindowRequested`; WebKitGTK `decide-policy`. Позволен е само app origin-ът; `https:` линкове отиват в системния браузър през `allowedExternal`; всичко друго се отказва.
- [ ] **Step 2:** Ако пазачът не може да се инсталира, app-ът спира с грешка (не тръгва незащитен).
- [ ] **Step 3:** Каквото не може да се компилира или пусне тук, се проверява в CI и се описва в `docs/MANUAL_TEST.md`. Commit.
- [ ] **Step 4:** Печат на Linux и Windows: рендерирането на HTML бележки и етикети (Task 10 го остави като `printing is not supported on this platform yet`). Windows: провери `go-webview2` `ICoreWebView2_16.Print` преди COM на ръка; Linux: WebKitGTK `webkit_print_operation_print`. Принтерните списъци и командите за чекмеджето са вече написани, но непроверени.

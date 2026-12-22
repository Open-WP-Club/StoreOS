// Package app is the StoreOS desktop app (Wails). main.go at the repository root only embeds
// dist/ and package.json (go:embed cannot reach outside its directory) and calls Run.
package app

import (
	"io/fs"
	"log"
	"log/slog"
	"os"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

// packageJSON is the embedded package.json (set by Run; tests load it from disk).
var packageJSON []byte

// App is the bound service; later tasks hang their methods and services off it.
// Every exported method is callable from the page: validate the arguments.
// The page calls them by name as BindingPrefix + "<Method>" (Wails: package path + type name);
// TestBindingPrefix keeps src/platform/wails.ts in step if this package or type moves.
type App struct {
	notifier atomic.Pointer[notifications.NotificationService]
	updates  *updateService
	mcp      *mcpControl
}

// BindingPrefix is what Wails names App's bound methods with.
const BindingPrefix = "github.com/Open-WP-Club/StoreOS/internal/app.App."

// productName is the one place the product name lives in Go. Packaging files repeat it as plain
// text (build/, scripts/package.sh); TestProductNameMatchesPackaging keeps them equal.
// It used to come from package.json build.productName, which no longer exists.
const productNameValue = "StoreOS - Built for WooCommerce"

func productName() string { return productNameValue }

func appOptions(name string, service *App, assets fs.FS) application.Options {
	return application.Options{
		Name:     name,
		Services: []application.Service{application.NewService(service)},
		// Never Debug: at Debug Wails logs every bound call with its arguments and result
		// (store data, the MCP token from McpToken). Release builds discard Wails logs anyway.
		LogLevel: slog.LevelInfo,
		// Quitting stops MCP; with StartAtLaunch the saved token stays for the next launch.
		OnShutdown: func() { service.mcp.stop("quit") },
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(assets),
			Middleware: application.ChainMiddleware(blockBrowserCalls, storeProxy(nil)),
		},
	}
}

// Run starts the app. assets is the built frontend (dist/), pkg the raw package.json.
func Run(assets fs.FS, pkg []byte) {
	packageJSON = pkg
	// The stdio shim runs before Wails: no window, no app state.
	if len(os.Args) == 2 && os.Args[1] == "--mcp-stdio" {
		os.Exit(runMcpStdio())
	}
	name := productName()
	service := &App{}
	app := application.New(appOptions(name, service, assets))

	startNotifications(app, service)
	startUpdater(app, service)
	startMcp(app, service, appVersion())
	installNavigationGuard()
	app.Menu.SetApplicationMenu(buildMenu(app, func() { service.McpDisable() }))

	newWindow := func() {
		service.mcp.windowOpened()
		w := app.Window.NewWithOptions(application.WebviewWindowOptions{
			Title:  name,
			Width:  1400,
			Height: 900,
			URL:    "/",
		})
		// MCP answers through the page: with the window gone it stops (any window, fail closed).
		w.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) {
			service.mcp.stop("window-closed")
		})
	}
	newWindow()
	// Like Electron on macOS: closing the window keeps the app running, the dock icon reopens it.
	app.Event.OnApplicationEvent(events.Mac.ApplicationShouldHandleReopen, func(*application.ApplicationEvent) {
		if len(app.Window.GetAll()) == 0 {
			application.InvokeSync(newWindow)
		}
	})

	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}

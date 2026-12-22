package main

import (
	"embed"
	"encoding/json"
	"log"
	"sync/atomic"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

// Built by `vite build`; dist/ must exist before any go command that compiles this package.
//
//go:embed all:dist
var assets embed.FS

//go:embed package.json
var packageJSON []byte

// App is the bound service; later tasks hang their methods and services off it.
// Every exported method is callable from the page: validate the arguments.
type App struct {
	notifier atomic.Pointer[notifications.NotificationService]
	updates  *updateService
}

func productName() string {
	var pkg struct {
		Build struct {
			ProductName string `json:"productName"`
		} `json:"build"`
	}
	if err := json.Unmarshal(packageJSON, &pkg); err != nil {
		log.Fatal(err)
	}
	return pkg.Build.ProductName
}

func main() {
	name := productName()
	service := &App{}
	app := application.New(application.Options{
		Name:     name,
		Services: []application.Service{application.NewService(service)},
		Assets: application.AssetOptions{
			Handler:    application.AssetFileServerFS(assets),
			Middleware: application.ChainMiddleware(blockBrowserCalls, storeProxy(nil)),
		},
	})

	startNotifications(app, service)
	startUpdater(app, service)
	installNavigationGuard()
	app.Menu.SetApplicationMenu(buildMenu(app))

	newWindow := func() {
		app.Window.NewWithOptions(application.WebviewWindowOptions{
			Title:  name,
			Width:  1400,
			Height: 900,
			URL:    "/",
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

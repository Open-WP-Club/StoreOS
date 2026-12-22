package main

import (
	"runtime"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// buildMenu is the app menu (the Electron app's createMenu(), ported).
// stopMcp is the MCP kill switch: stop and revoke the token.
func buildMenu(app *application.App, stopMcp func()) *application.Menu {
	menu := app.Menu.New()
	clearCache := func(*application.Context) { app.Event.Emit("clear-cache") }

	if runtime.GOOS == "darwin" {
		m := menu.AddSubmenu(app.Config().Name)
		m.AddRole(application.About)
		m.AddSeparator()
		m.Add("Clear Cache").SetAccelerator("Cmd+Shift+Delete").OnClick(clearCache)
		m.AddSeparator()
		m.AddRole(application.ServicesMenu)
		m.AddSeparator()
		m.AddRole(application.Hide)
		m.AddRole(application.HideOthers)
		m.AddRole(application.UnHide)
		m.AddSeparator()
		m.AddRole(application.Quit)
	}

	file := menu.AddSubmenu("File")
	file.Add("Clear Cache").OnClick(clearCache)
	file.AddSeparator()
	file.Add("Stop AI Access (MCP)").SetAccelerator("CmdOrCtrl+Shift+M").OnClick(func(*application.Context) { stopMcp() })
	file.AddSeparator()
	file.Add("Quit").SetAccelerator("CmdOrCtrl+Q").OnClick(func(*application.Context) { app.Quit() })

	edit := menu.AddSubmenu("Edit")
	edit.AddRole(application.Undo)
	edit.AddRole(application.Redo)
	edit.AddSeparator()
	edit.AddRole(application.Cut)
	edit.AddRole(application.Copy)
	edit.AddRole(application.Paste)
	edit.AddRole(application.SelectAll)

	view := menu.AddSubmenu("View")
	view.AddRole(application.Reload)
	view.AddRole(application.ForceReload)
	view.AddRole(application.OpenDevTools)
	view.AddSeparator()
	view.AddRole(application.ResetZoom)
	view.AddRole(application.ZoomIn)
	view.AddRole(application.ZoomOut)
	view.AddSeparator()
	view.AddRole(application.ToggleFullscreen)

	return menu
}

//go:build windows

package main

import (
	"errors"
	"reflect"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/Open-WP-Club/StoreOS/internal/winwv2"
)

// Wails serves the app from http://wails.localhost on Windows (source: pkg/application, not run).
const windowsAppScheme, windowsAppHost = "http", "wails.localhost"

// installNavigationGuard: UNTESTED (written without a Windows machine; CI only compiles it).
//
// Wails v3.1.0 neither hooks navigation nor exposes the window's ICoreWebView2, so the pointer is
// read from Wails' private fields by reflection (impl -> chromium -> webview) and the guard is
// attached with raw COM (internal/winwv2). RE-CHECK ON EVERY WAILS VERSION BUMP: a renamed field
// makes the app stop at startup (fail closed), it never runs without the guard.
func installNavigationGuard() {
	guardEachWindow(
		[]events.WindowEventType{events.Windows.WebViewNavigationCompleted, events.Common.WindowShow},
		func(w application.Window) (bool, error) {
			p, err := wailsWebView(w)
			if p.P == nil || err != nil {
				return false, err // nil, nil: the web view is not created yet
			}
			err = winwv2.Guard(p, func(uri string, newWindow bool) bool {
				return navDecide(uri, windowsAppScheme, windowsAppHost) && !newWindow
			})
			return err == nil, err
		})
}

// wailsWebView returns the window's ICoreWebView2, or a zero Obj while it does not exist yet.
func wailsWebView(w application.Window) (winwv2.Obj, error) {
	v := reflect.ValueOf(w)
	if v.Kind() != reflect.Pointer || v.IsNil() {
		return winwv2.Obj{}, errors.New("unexpected window type")
	}
	// (*WebviewWindow).impl is an interface holding *windowsWebviewWindow.
	impl := v.Elem().FieldByName("impl")
	if !impl.IsValid() || impl.Kind() != reflect.Interface {
		return winwv2.Obj{}, errors.New("Wails layout changed: WebviewWindow.impl")
	}
	if impl.IsNil() {
		return winwv2.Obj{}, nil
	}
	win := impl.Elem()
	if win.Kind() != reflect.Pointer {
		return winwv2.Obj{}, errors.New("Wails layout changed: impl is not a pointer")
	}
	chromium := win.Elem().FieldByName("chromium")
	if !chromium.IsValid() || chromium.Kind() != reflect.Pointer {
		return winwv2.Obj{}, errors.New("Wails layout changed: windowsWebviewWindow.chromium")
	}
	if chromium.IsNil() {
		return winwv2.Obj{}, nil
	}
	webview := chromium.Elem().FieldByName("webview")
	if !webview.IsValid() || webview.Kind() != reflect.Pointer {
		return winwv2.Obj{}, errors.New("Wails layout changed: Chromium.webview")
	}
	if webview.IsNil() {
		return winwv2.Obj{}, nil
	}
	return winwv2.Obj{P: webview.UnsafePointer()}, nil
}

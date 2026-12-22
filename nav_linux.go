//go:build linux && cgo && !purego

package main

/*
#include <stdlib.h>
// 0 = guard installed on this window's web view; 1 = no web view found (not created yet); 2 = error.
int storeosGuardWindow(void *gtkWindow);
*/
import "C"

import (
	"errors"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// WebKitGTK serves the app from wails://localhost (see docs/superpowers/plans/wails-spike-results.md).
const linuxAppScheme, linuxAppHost = "wails", "localhost"

// installNavigationGuard: UNTESTED (written without a Linux machine; CI only compiles it).
// The guard is a WebKit "decide-policy" handler on the Wails window's WebKitWebView (found by
// walking the GTK widget tree) plus a "create" handler that never opens a new view.
func installNavigationGuard() {
	guardEachWindow(
		[]events.WindowEventType{events.Linux.WindowLoadStarted, events.Linux.WindowLoadFinished, events.Common.WindowShow},
		func(w application.Window) (bool, error) {
			native := w.NativeWindow()
			if native == nil {
				return false, nil
			}
			switch C.storeosGuardWindow(native) {
			case 0:
				return true, nil
			case 1:
				return false, nil
			}
			return false, errors.New("WebKit signal handlers could not be connected")
		})
}

//export storeosNavDecide
func storeosNavDecide(uri *C.char) C.int {
	if navDecide(C.GoString(uri), linuxAppScheme, linuxAppHost) {
		return 1
	}
	return 0
}

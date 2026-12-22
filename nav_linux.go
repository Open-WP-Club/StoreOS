//go:build linux && cgo && !purego

package main

/*
#include <stdlib.h>
#include <stdint.h>
// 0 = guard installed on this window's web view; 1 = no web view found; 2 = error.
int storeosGuardWindow(void *gtkWindow);
// The window's WebKitWebView (its identity), or NULL.
void *storeosWebView(void *gtkWindow);
void storeosRef(uintptr_t obj);
void storeosUnref(uintptr_t obj);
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
		func(w application.Window) (uintptr, error) {
			native := w.NativeWindow()
			if native == nil {
				return 0, nil
			}
			return uintptr(C.storeosWebView(native)), nil // 0: no web view (yet)
		},
		func(w application.Window) error {
			if native := w.NativeWindow(); native != nil && C.storeosGuardWindow(native) == 0 {
				return nil
			}
			return errors.New("WebKit signal handlers could not be connected")
		},
		func(id uintptr) { C.storeosRef(C.uintptr_t(id)) },
		func(id uintptr) { C.storeosUnref(C.uintptr_t(id)) })
}

//export storeosNavDecide
func storeosNavDecide(uri *C.char) C.int {
	if navDecide(C.GoString(uri), linuxAppScheme, linuxAppHost) {
		return 1
	}
	return 0
}

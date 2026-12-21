package main

/*
#cgo CFLAGS: -x objective-c -mmacosx-version-min=12.0
#cgo LDFLAGS: -framework Cocoa -framework WebKit -mmacosx-version-min=12.0
void installNavigationGuard(void);
*/
import "C"

import "github.com/wailsapp/wails/v3/pkg/application"

// Wails v3.1.0 has no navigation hook: WKWebView would follow any link away from the app and
// ignore target=_blank. ponytail: macOS only; Windows/Linux need their own guard before shipping.
func installNavigationGuard() { C.installNavigationGuard() }

//export openExternal
func openExternal(raw *C.char) {
	link := C.GoString(raw)
	if app := application.Get(); app != nil && allowedExternal(link) {
		_ = app.Browser.OpenURL(link)
	}
}

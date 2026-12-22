//go:build darwin

package printing

/*
#cgo CFLAGS: -x objective-c -fobjc-arc -mmacosx-version-min=12.0
#cgo LDFLAGS: -framework Cocoa -framework WebKit -mmacosx-version-min=12.0
#include <stdlib.h>
// printer == NULL: system print dialog. savePath != NULL: write a PDF instead of printing (tests).
// Returns NULL on success, else a malloc'd message.
char *storeosPrint(const char *html, const char *printer, const char *savePath, double wMM, double hMM, double padMM, double loadSeconds);
void storeosRunApp(void);
*/
import "C"

import (
	"errors"
	"unsafe"
)

// Each job is its own hidden WKWebView (JS off, navigation refused, non-persistent storage) in an
// off-screen window, printed with NSPrintOperation. It is not a Wails window, so the Wails
// navigation guard (nav_darwin.m) and the Wails runtime never see it.
func platformBackend() Backend {
	return Backend{
		Printers: lpPrinters,
		Render:   func(html, printer string, page Page) error { return renderDarwin(html, printer, "", page) },
		Kick:     lpKick,
	}
}

func renderDarwin(html, printer, savePath string, page Page) error {
	cHTML := C.CString(html)
	defer C.free(unsafe.Pointer(cHTML))
	var cPrinter, cSave *C.char
	if printer != "" {
		cPrinter = C.CString(printer)
		defer C.free(unsafe.Pointer(cPrinter))
	}
	if savePath != "" {
		cSave = C.CString(savePath)
		defer C.free(unsafe.Pointer(cSave))
	}
	msg := C.storeosPrint(cHTML, cPrinter, cSave, C.double(page.W), C.double(page.H), C.double(page.pad()), C.double(loadWait.Seconds()))
	if msg == nil {
		return nil
	}
	defer C.free(unsafe.Pointer(msg))
	return errors.New(C.GoString(msg))
}

// runApp is for tests only: go test has no application loop on the main thread.
func runApp() { C.storeosRunApp() }

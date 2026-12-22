//go:build linux && cgo && !purego

package printing

/*
#include <stdlib.h>
// Returns NULL on success, else a malloc'd message. printer == NULL: the GTK print dialog.
char *storeosPrint(const char *html, const char *printer, double loadSeconds, double limitSeconds, unsigned long id);
*/
import "C"

import (
	"errors"
	"sync"
	"sync/atomic"
	"unsafe"
)

// UNTESTED: written on macOS and never compiled against GTK/WebKitGTK here (CI is the first
// compile). Each job is a hidden WebKitWebView (scripts off, ephemeral storage, navigation refused)
// in a window that is never shown, printed with webkit_print_operation. Not a Wails window, so
// the navigation guard and the Wails runtime never see it. Needs WebKitGTK >= 2.40
// (webkit_web_view_evaluate_javascript).
var (
	jobPages sync.Map // id -> Page, read back by storeosPaper
	jobID    atomic.Uint64
)

func renderLinux(html, printer string, page Page) error {
	id := jobID.Add(1)
	jobPages.Store(id, page)
	defer jobPages.Delete(id)
	cHTML := C.CString(html)
	defer C.free(unsafe.Pointer(cHTML))
	var cPrinter *C.char
	if printer != "" {
		cPrinter = C.CString(printer)
		defer C.free(unsafe.Pointer(cPrinter))
	}
	// A dialog may stay open a long while; a silent print should not take a minute.
	limit := 60.0
	if printer == "" {
		limit = 600
	}
	msg := C.storeosPrint(cHTML, cPrinter, C.double(loadWait.Seconds()), C.double(limit), C.ulong(id))
	if msg == nil {
		return nil
	}
	defer C.free(unsafe.Pointer(msg))
	return errors.New(C.GoString(msg))
}

// storeosPaper gives the C side the paper for a job, from the same Page.Paper as the other OSes.
//
//export storeosPaper
func storeosPaper(id C.ulong, contentPx C.double, w, h *C.double, landscape *C.int) {
	v, _ := jobPages.Load(uint64(id))
	page, _ := v.(Page)
	if page.W == 0 {
		page = defaultPage
	}
	pw, ph, l := page.Paper(float64(contentPx))
	*w, *h, *landscape = C.double(pw), C.double(ph), 0
	if l {
		*landscape = 1
	}
}

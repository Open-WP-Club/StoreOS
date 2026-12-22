//go:build windows

package printing

import (
	"errors"
	"fmt"
	"log"
	"math"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/wailsapp/go-webview2/pkg/edge"
	"golang.org/x/sys/windows"

	"github.com/Open-WP-Club/StoreOS/internal/winwv2"
)

// UNTESTED: written on macOS and only cross-compiled (GOOS=windows go vet). Nobody has run it,
// on a printer or without one.
//
// Each job is its own hidden WebView2 (own user-data folder, scripts off, navigation refused) in a
// window that is never shown, printed with ICoreWebView2_16.Print to the named printer. It is not
// a Wails window, so the Wails navigation guard and runtime never see it.

// Indexes (with inherited methods) from the Wails v3.1.0 bindings; see internal/winwv2/doc.go.
const (
	iidWebView16     = "{0EB34DC9-9F91-41E1-8639-95CD5943906B}"
	iidEnvironment6  = "{e59ee362-acbd-4857-9a8e-d3644d9459a9}"
	iidPrintSettings = "{CA7F0E1F-3484-41D1-8C1A-65CD44A63F8D}" // ICoreWebView2PrintSettings2

	wvGetSettings    = 3
	wvExecuteScript  = 29
	wv16Print        = 113
	env6CreatePrint  = 14
	settingsGetJS    = 3
	settingsPutJS    = 4
	settingsPutWebMs = 6 // IsWebMessageEnabled
	psPutOrient      = 4
	psPutScale       = 6
	psPutWidth       = 8
	psPutHeight      = 10
	psPutMarginTop   = 12
	psPutBackgrounds = 20
	psPutHeaderFoot  = 24
	ps2PutPrinter    = 44
	ctrlClose        = 24
)

var (
	user32          = windows.NewLazySystemDLL("user32.dll")
	pCreateWindowEx = user32.NewProc("CreateWindowExW")
	pDestroyWindow  = user32.NewProc("DestroyWindow")
	pPeekMessage    = user32.NewProc("PeekMessageW")
	pTranslateMsg   = user32.NewProc("TranslateMessage")
	pDispatchMsg    = user32.NewProc("DispatchMessageW")
	pMsgWait        = user32.NewProc("MsgWaitForMultipleObjects")
)

type winMsg struct {
	hwnd    uintptr
	message uint32
	wParam  uintptr
	lParam  uintptr
	time    uint32
	pt      struct{ x, y int32 }
}

// pump runs the thread's message loop (WebView2 callbacks arrive through it) until done() or d.
func pump(done func() bool, d time.Duration) bool {
	deadline := time.Now().Add(d)
	for !done() {
		if time.Now().After(deadline) {
			return false
		}
		var m winMsg
		for {
			r, _, _ := pPeekMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0, 1 /*PM_REMOVE*/)
			if r == 0 {
				break
			}
			pTranslateMsg.Call(uintptr(unsafe.Pointer(&m)))
			pDispatchMsg.Call(uintptr(unsafe.Pointer(&m)))
		}
		pMsgWait.Call(0, 0, 0, 10 /*ms*/, 0x4FF /*QS_ALLINPUT*/)
	}
	return true
}

func f64(v float64) uintptr { return uintptr(math.Float64bits(v)) }

func renderWindows(html, printer string, page Page) error {
	if printer == "" {
		// ponytail: the system dialog needs a visible WebView2 host (ShowPrintUI); not built yet.
		return errors.New("choose a printer in the settings: the print dialog is not available on Windows yet")
	}
	res := make(chan error, 1)
	go func() { res <- printJob(html, printer, page) }()
	select {
	case err := <-res:
		return err
	case <-time.After(90 * time.Second):
		return errors.New("print timed out") // the job's thread is left behind
	}
}

func printJob(html, printer string, page Page) (err error) {
	runtime.LockOSThread() // COM apartment, window and message loop all live on this thread
	defer runtime.UnlockOSThread()
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("print failed: %v", r)
		}
	}()
	if e := windows.CoInitializeEx(0, windows.COINIT_APARTMENTTHREADED); e != nil && e != windows.Errno(1 /*S_FALSE*/) {
		return fmt.Errorf("print failed: COM: %w", e)
	}
	defer windows.CoUninitialize()

	dir, e := os.MkdirTemp("", "storeos-print-*")
	if e != nil {
		return e
	}
	defer func() { // the browser process lets go of its folder a little after the view closes
		go func() {
			for i := 0; i < 15; i++ {
				if os.RemoveAll(dir) == nil {
					return
				}
				time.Sleep(time.Second)
			}
		}()
	}()

	className, _ := windows.UTF16PtrFromString("STATIC")
	width := int32(math.Round(page.W * 96 / 25.4))
	hwnd, _, _ := pCreateWindowEx.Call(0, uintptr(unsafe.Pointer(className)), 0, 0x80000000, /*WS_POPUP*/
		0, 0, uintptr(width), 600, 0, 0, 0, 0)
	if hwnd == 0 {
		return errors.New("print failed: no host window")
	}
	defer pDestroyWindow.Call(hwnd) // never shown

	var loaded atomic.Bool
	chromium := edge.NewChromium()
	chromium.DataPath = dir
	// ponytail: go-webview2 calls os.Exit(1) after this callback if the environment cannot be
	// created. The main window runs on the same WebView2 runtime, so that should not happen.
	chromium.SetErrorCallback(func(e error) { log.Printf("print: WebView2: %v", e) })
	chromium.NavigationCompletedCallback = func(*edge.ICoreWebView2, *edge.ICoreWebView2NavigationCompletedEventArgs) {
		loaded.Store(true)
	}
	if !chromium.Embed(hwnd) {
		return errors.New("print failed: WebView2 did not start")
	}
	chromium.Resize()
	defer func() {
		chromium.ShuttingDown()
		winwv2.Obj{P: unsafe.Pointer(chromium.GetController())}.Call(ctrlClose)
	}()
	ctrl := chromium.GetController()
	wvEdge, e := ctrl.GetCoreWebView2()
	if e != nil {
		return fmt.Errorf("print failed: %w", e)
	}
	wv := winwv2.Obj{P: unsafe.Pointer(wvEdge)}

	// Scripts off before anything loads. This does not stop our own ExecuteScript below.
	settings, e := wv.Out(wvGetSettings)
	if e != nil {
		return fmt.Errorf("print failed: settings: %w", e)
	}
	settings.Call(settingsPutJS, 0)
	settings.Call(settingsPutWebMs, 0)
	var js int32
	if e := winwv2.HR(settings.Call(settingsGetJS, uintptr(unsafe.Pointer(&js)))); e != nil || js != 0 {
		return errors.New("print failed: could not turn scripts off")
	}
	if e := winwv2.Guard(wv, func(uri string, newWindow bool) bool { return !newWindow && printNavAllowed(uri) }); e != nil {
		return fmt.Errorf("print failed: guard: %w", e)
	}

	chromium.NavigateToString(html)
	pump(loaded.Load, loadWait) // a slow image (the logo) holds the print for loadWait at most

	contentPx := 0.0
	if page.H <= 0 {
		contentPx = measureHeight(wv)
	}
	w, h, landscape := page.Paper(contentPx)
	return doPrint(wv, winwv2.Obj{P: unsafe.Pointer(chromium.Environment())}, printer, w, h, landscape)
}

// measureHeight asks the page for its content height (CSS px); 800 if that fails.
func measureHeight(wv winwv2.Obj) float64 {
	script, _ := windows.UTF16PtrFromString("Math.ceil(document.body.getBoundingClientRect().bottom + parseFloat(getComputedStyle(document.body).marginBottom))")
	var px atomic.Value
	h := winwv2.NewHandler(func(code, result uintptr) uintptr {
		if int32(code) >= 0 && result != 0 {
			s := windows.UTF16PtrToString((*uint16)(*(*unsafe.Pointer)(unsafe.Pointer(&result))))
			if v, err := strconv.ParseFloat(strings.TrimSpace(s), 64); err == nil {
				px.Store(v)
			}
		}
		px.CompareAndSwap(nil, 800.0) // answered, with nothing usable
		return 0
	})
	if winwv2.HR(wv.Call(wvExecuteScript, uintptr(unsafe.Pointer(script)), uintptr(h.P))) != nil {
		return 800
	}
	pump(func() bool { return px.Load() != nil }, 5*time.Second)
	if v, ok := px.Load().(float64); ok && v > 0 {
		return v
	}
	return 800
}

func doPrint(wv, env winwv2.Obj, printer string, wMM, hMM float64, landscape bool) error {
	v16, e := wv.QI(iidWebView16)
	if e != nil {
		return errors.New("print failed: this WebView2 runtime cannot print; update Microsoft Edge WebView2")
	}
	env6, e := env.QI(iidEnvironment6)
	if e != nil {
		return errors.New("print failed: this WebView2 runtime cannot print; update Microsoft Edge WebView2")
	}
	ps, e := env6.Out(env6CreatePrint)
	if e != nil {
		return fmt.Errorf("print failed: settings: %w", e)
	}
	ps2, e := ps.QI(iidPrintSettings)
	if e != nil {
		return fmt.Errorf("print failed: settings: %w", e)
	}
	name, e := windows.UTF16PtrFromString(printer)
	if e != nil {
		return errors.New("unknown printer")
	}
	orient := uintptr(0)
	if landscape {
		orient = 1
	}
	for _, c := range []struct {
		o   winwv2.Obj
		idx int
		v   uintptr
	}{
		{ps, psPutOrient, orient},
		{ps, psPutScale, f64(1)},
		{ps, psPutWidth, f64(wMM / 25.4)}, // inches
		{ps, psPutHeight, f64(hMM / 25.4)},
		// margins: top, bottom, left, right are 12, 14, 16, 18
		{ps, psPutMarginTop, f64(0)}, {ps, psPutMarginTop + 2, f64(0)}, {ps, psPutMarginTop + 4, f64(0)}, {ps, psPutMarginTop + 6, f64(0)},
		{ps, psPutBackgrounds, 0},
		{ps, psPutHeaderFoot, 0},
		{ps2, ps2PutPrinter, uintptr(unsafe.Pointer(name))},
	} {
		if e := winwv2.HR(c.o.Call(c.idx, c.v)); e != nil {
			return fmt.Errorf("print failed: setting %d: %w", c.idx, e)
		}
	}
	runtime.KeepAlive(name) // the printer name travels as a bare uintptr in the table above

	var done atomic.Bool
	var code, status uintptr
	h := winwv2.NewHandler(func(errCode, st uintptr) uintptr {
		code, status = errCode, st
		done.Store(true)
		return 0
	})
	if e := winwv2.HR(v16.Call(wv16Print, uintptr(ps.P), uintptr(h.P))); e != nil {
		return fmt.Errorf("print failed: %w", e)
	}
	if !pump(done.Load, 60*time.Second) {
		return errors.New("print timed out")
	}
	switch {
	case int32(code) < 0:
		return fmt.Errorf("print failed: HRESULT 0x%08x", uint32(code))
	case status == 1:
		return errors.New("printer unavailable")
	case status != 0:
		return errors.New("print failed")
	}
	return nil
}

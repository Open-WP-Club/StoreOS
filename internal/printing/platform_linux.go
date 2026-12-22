//go:build linux && cgo && !purego

package printing

// UNTESTED: written on macOS; CI compiles it, nobody has run it. Printer list and drawer are CUPS
// (lpstat / lp -o raw), the page render is a hidden WebKitGTK view (render_linux.go).
func platformBackend() Backend {
	return Backend{Printers: lpPrinters, Render: renderLinux, Kick: lpKick}
}

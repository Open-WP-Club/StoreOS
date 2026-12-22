//go:build !darwin && !windows && !(linux && cgo && !purego)

package printing

import "errors"

// Not macOS, Windows or Linux with GTK/cgo: the printer list and the drawer (CUPS) work where lp exists,
// the page render does not exist.
func platformBackend() Backend {
	return Backend{
		Printers: lpPrinters,
		Render:   func(string, string, Page) error { return errors.New("printing is not supported on this platform yet") },
		Kick:     lpKick,
	}
}

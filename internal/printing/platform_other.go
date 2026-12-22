//go:build !darwin && !windows

package printing

import "errors"

// UNTESTED and incomplete: the printer list and the drawer (CUPS) are done, the page render is not.
// ponytail: Linux needs a hidden WebKitGTK view + webkit_print_operation (plan task 19; the app
// refuses to start on Linux until then).
func platformBackend() Backend {
	return Backend{
		Printers: lpPrinters,
		Render:   func(string, string, Page) error { return errors.New("printing is not supported on this platform yet") },
		Kick:     lpKick,
	}
}

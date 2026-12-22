package main

import (
	"net/url"
	"strings"

	"github.com/wailsapp/wails/v3/pkg/application"
)

// navAllowed is the whole navigation policy of the Windows and Linux guards: only the app's own
// origin (scheme + host) and about:blank may load in a window; nothing else, whatever the scheme.
func navAllowed(raw, scheme, host string) bool {
	if strings.EqualFold(raw, "about:blank") {
		return true
	}
	u, err := url.Parse(raw)
	return err == nil && strings.EqualFold(u.Scheme, scheme) && strings.EqualFold(u.Hostname(), host) && u.User == nil
}

// navDecide answers the native guards: true = let the page load. A refused https link goes to the
// system browser (same filter as macOS: allowedExternal); every other refused URL is dropped.
func navDecide(raw, scheme, host string) bool {
	if navAllowed(raw, scheme, host) {
		return true
	}
	if allowedExternal(raw) {
		if app := application.Get(); app != nil {
			go func() { _ = app.Browser.OpenURL(raw) }()
		}
	}
	return false
}

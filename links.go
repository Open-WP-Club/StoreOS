package main

import "net/url"

// allowedExternal reports whether a link may be handed to the system browser.
func allowedExternal(raw string) bool {
	u, err := url.Parse(raw)
	return err == nil && u.Scheme == "https" && u.Hostname() != ""
}

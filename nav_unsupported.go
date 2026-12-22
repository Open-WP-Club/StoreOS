//go:build !darwin && !windows && !(linux && cgo && !purego)

package main

import "log"

// Fail closed: without a navigation guard a remote page could reach the Wails runtime. Windows,
// macOS and Linux (cgo, GTK) have guards; anything else (e.g. Linux with purego) does not.
func installNavigationGuard() {
	log.Fatal("StoreOS: no navigation guard on this platform; refusing to start")
}

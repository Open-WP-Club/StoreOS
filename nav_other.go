//go:build !darwin

package main

import "log"

// Fail closed: without a navigation guard a remote page could reach the Wails runtime.
// ponytail: macOS only until plan task 19 implements the Windows/Linux guards.
func installNavigationGuard() {
	log.Fatal("StoreOS: no navigation guard on this platform yet; refusing to start")
}

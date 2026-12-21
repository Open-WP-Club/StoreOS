//go:build !darwin

package main

// ponytail: no navigation guard off macOS yet (see nav_darwin.go).
func installNavigationGuard() {}

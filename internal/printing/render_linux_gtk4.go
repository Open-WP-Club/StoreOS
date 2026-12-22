//go:build linux && cgo && !purego && !gtk3

package printing

/*
#cgo pkg-config: gtk4 webkitgtk-6.0
*/
import "C"

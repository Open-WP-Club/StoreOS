//go:build linux && cgo && !purego && gtk3

package printing

/*
#cgo pkg-config: gtk+-3.0 webkit2gtk-4.1
*/
import "C"

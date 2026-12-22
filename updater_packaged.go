//go:build production

package main

// packaged is true in release builds (`-tags production`); dev builds never update.
const packaged = true

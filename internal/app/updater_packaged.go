//go:build production

package app

// packaged is true in release builds (`-tags production`); dev builds never update.
const packaged = true

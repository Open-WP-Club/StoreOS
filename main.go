// StoreOS entry point. Everything else lives in internal/app; this file stays at the root
// because go:embed cannot reach outside its directory and dist/ (built by `vite build`)
// and package.json live here. dist/ must exist before any go command that compiles this package.
package main

import (
	"embed"

	"github.com/Open-WP-Club/StoreOS/internal/app"
)

//go:embed all:dist
var assets embed.FS

//go:embed package.json
var packageJSON []byte

func main() { app.Run(assets, packageJSON) }

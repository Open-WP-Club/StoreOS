module github.com/Open-WP-Club/StoreOS

go 1.26.0

// Keep `go ./...` out of the JS dependencies (some npm packages ship .go files).
ignore node_modules

require (
	github.com/wailsapp/go-webview2 v1.0.23
	github.com/wailsapp/wails/v3 v3.1.0
	github.com/zalando/go-keyring v0.2.9
	go.bug.st/serial v1.8.0
	golang.org/x/sys v0.51.0
)

require (
	git.sr.ht/~jackmordaunt/go-toast/v2 v2.0.3 // indirect
	github.com/coder/websocket v1.8.17 // indirect
	github.com/danieljoos/wincred v1.2.3 // indirect
	github.com/ebitengine/purego v0.11.3 // indirect
	github.com/go-ole/go-ole v1.3.0 // indirect
	github.com/godbus/dbus/v5 v5.2.4 // indirect
	github.com/jchv/go-winloader v0.0.0-20250406163304-c1995be93bd1 // indirect
	golang.org/x/mod v0.44.0 // indirect
	golang.org/x/term v0.49.0 // indirect
)

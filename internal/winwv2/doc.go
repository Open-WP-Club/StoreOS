// Package winwv2 is a small raw-COM layer over WebView2 for Windows: calling vtable methods by
// index, event handlers written in Go, and the navigation guard. It exists because the published
// go-webview2 v1.0.23 bindings are wrong for what we need (checked 2026-12-22): the *Print*,
// *PrintSettings2* and *Environment6* types use a vtable without the inherited methods (Print is
// at index 3 there, but 113 in the real ICoreWebView2_16), and its wrappers pass pointers to
// BOOL/double by-value parameters and a nil out-pointer to get_Uri. Wails v3.1.0 has correct
// bindings, but under internal/ (not importable).
//
// Vtable indexes below come from the Wails v3.1.0 sources (internal/webview2/pkg/webview2),
// counted with the inherited methods. UNTESTED: written on macOS, only cross-compiled.
package winwv2

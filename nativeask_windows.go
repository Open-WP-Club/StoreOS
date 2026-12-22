//go:build windows

package main

import "github.com/wailsapp/wails/v3/pkg/w32"

// Without comctl32 v6 Wails shows a Yes/No MessageBox with Yes (Allow) as the default, so MCP
// refuses instead of asking. A TaskDialog that fails at run time still falls back inside Wails
// (see docs/MCP.md, residual risks).
func init() { nativeDialogSafe = w32.TaskDialogAvailable }

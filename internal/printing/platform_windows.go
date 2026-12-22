//go:build windows

package printing

import (
	"context"
	"os/exec"
	"strings"
)

// UNTESTED: the printer list (Get-Printer), the drawer (winspool RAW via PowerShell) and the page
// render (render_windows.go) were written on macOS and never run on Windows.
func platformBackend() Backend {
	return Backend{
		Printers: func(ctx context.Context) ([]string, error) {
			out, err := exec.CommandContext(ctx, "powershell.exe", "-NoProfile", "-NonInteractive",
				"-Command", "Get-Printer | ForEach-Object { $_.Name }").Output()
			if err != nil {
				return nil, err
			}
			var names []string
			for _, line := range strings.Split(string(out), "\n") {
				if line = strings.TrimSpace(line); line != "" {
					names = append(names, line)
				}
			}
			return names, nil
		},
		Render: renderWindows,
		Kick:   winKick,
	}
}

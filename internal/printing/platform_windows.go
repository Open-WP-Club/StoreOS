//go:build windows

package printing

import (
	"context"
	"errors"
	"os/exec"
	"strings"
)

// UNTESTED and incomplete: the printer list and the drawer (winspool RAW via PowerShell) are done,
// the page render is not.
// ponytail: Windows needs a hidden WebView2 + ICoreWebView2_16.Print (plan task 19; the app
// refuses to start on Windows until then). github.com/wailsapp/go-webview2 is not a dependency yet.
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
		Render: func(string, string, Page) error { return errors.New("printing is not supported on this platform yet") },
		Kick:   winKick,
	}
}

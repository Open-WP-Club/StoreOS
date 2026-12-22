// Package printing prints receipts and labels (HTML from the page) and kicks the cash drawer.
// Port of the `receipt:` handlers in electron/main.js. The HTML is rendered by a native,
// script-less, hidden web view per OS (see render_*.go); only macOS is implemented.
package printing

import (
	"context"
	_ "embed"
	"encoding/base64"
	"os"
	"os/exec"
	"regexp"
	"strings"
	"sync"
	"time"
	"unicode/utf16"
)

const (
	maxHTML = 200 * 1024
	// loadWait is how long a slow image (the logo) may delay printing.
	loadWait = 2 * time.Second
)

// DrawerKick is ESC p 0 25 250.
var DrawerKick = []byte{0x1b, 0x70, 0x00, 0x19, 0xfa}

// Result is the shape the Electron IPC handler answers with.
type Result struct {
	Success bool   `json:"success"`
	Error   string `json:"error,omitempty"`
}

// Request is the untrusted page payload.
type Request struct {
	HTML       string `json:"html"`
	Printer    string `json:"printer"`
	OpenDrawer bool   `json:"openDrawer"`
}

// Backend is the part that differs per OS (and what tests replace).
type Backend struct {
	Printers func(ctx context.Context) ([]string, error)
	// Render prints the page. printer == "" means the system print dialog.
	Render func(html, printer string, page Page) error
	// Kick sends raw bytes to a named printer.
	Kick func(ctx context.Context, printer string, data []byte) error
}

type Service struct {
	b  Backend
	mu sync.Mutex // one print at a time
}

func NewService() *Service { return &Service{b: platformBackend()} }

func NewServiceWith(b Backend) *Service { return &Service{b: b} }

// Printers returns the system printer names (empty when unavailable).
func (s *Service) Printers() []string {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	list, err := s.b.Printers(ctx)
	if err != nil || list == nil {
		return []string{}
	}
	return list
}

func asRequest(payload any) Request {
	p, _ := payload.(map[string]any)
	var r Request
	r.HTML, _ = p["html"].(string)
	r.Printer, _ = p["printer"].(string)
	r.OpenDrawer = p["openDrawer"] == true
	return r
}

// Print validates like electron/main.js: html up to 200 KB (JS string length, UTF-16 units),
// a named printer must be in the system list, the drawer only follows a successful print to one.
func (s *Service) Print(payload any) Result {
	r := asRequest(payload)
	if r.HTML == "" || len(utf16.Encode([]rune(r.HTML))) > maxHTML {
		return Result{Error: "invalid receipt"}
	}
	if r.Printer != "" && !contains(s.Printers(), r.Printer) {
		return Result{Error: "unknown printer"}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if err := s.b.Render(InjectCSP(r.HTML), r.Printer, ParsePage(r.HTML)); err != nil {
		return Result{Error: err.Error()}
	}
	if r.OpenDrawer && r.Printer != "" {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		if err := s.b.Kick(ctx, r.Printer, DrawerKick); err != nil {
			return Result{Error: err.Error()}
		}
	}
	return Result{Success: true}
}

// csp is added to whatever the page sent. Several policies all apply, so this can only tighten
// the page's own: no scripts, no network except https images (the store logo), inline styles.
const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https:; style-src 'unsafe-inline'">`

var (
	headTag = regexp.MustCompile(`(?i)<head(\s[^>]*)?>`)
	htmlTag = regexp.MustCompile(`(?i)<html(\s[^>]*)?>`)
	doctype = regexp.MustCompile(`(?i)^\s*<!doctype[^>]*>`)
)

// InjectCSP puts the policy first in <head> (adding one when missing, never before the doctype).
func InjectCSP(html string) string {
	if m := headTag.FindStringIndex(html); m != nil {
		return html[:m[1]] + csp + html[m[1]:]
	}
	if m := htmlTag.FindStringIndex(html); m != nil {
		return html[:m[1]] + "<head>" + csp + "</head>" + html[m[1]:]
	}
	if m := doctype.FindStringIndex(html); m != nil {
		return html[:m[1]] + "<head>" + csp + "</head>" + html[m[1]:]
	}
	return "<head>" + csp + "</head>" + html
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}

// lpPrinters lists CUPS destinations; `lpstat -e` (not -p) is not localized.
func lpPrinters(ctx context.Context) ([]string, error) {
	out, err := exec.CommandContext(ctx, "lpstat", "-e").Output()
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
}

// lpKick sends raw bytes through CUPS, as Electron did.
func lpKick(ctx context.Context, printer string, data []byte) error {
	cmd := exec.CommandContext(ctx, "lp", "-d", printer, "-o", "raw")
	cmd.Stdin = strings.NewReader(string(data))
	return cmd.Run()
}

//go:embed winrawprint.ps1
var winRawScript string

// WinRawCommand mirrors electron/winRawPrint.js: the script is fixed, printer and bytes travel
// only in env vars.
func WinRawCommand(printer string, data []byte, baseEnv []string) (file string, args, env []string) {
	units := utf16.Encode([]rune(winRawScript))
	raw := make([]byte, 0, len(units)*2)
	for _, u := range units {
		raw = append(raw, byte(u), byte(u>>8))
	}
	args = []string{"-NoProfile", "-NonInteractive", "-EncodedCommand", base64.StdEncoding.EncodeToString(raw)}
	env = append(append([]string{}, baseEnv...),
		"STOREOS_PRINTER="+printer,
		"STOREOS_RAW_DATA="+base64.StdEncoding.EncodeToString(data))
	return "powershell.exe", args, env
}

func winKick(ctx context.Context, printer string, data []byte) error {
	file, args, env := WinRawCommand(printer, data, os.Environ())
	cmd := exec.CommandContext(ctx, file, args...)
	cmd.Env = env
	return cmd.Run()
}

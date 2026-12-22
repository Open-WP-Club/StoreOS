package printing

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"os"
	"regexp"
	"slices"
	"strings"
	"testing"
	"unicode/utf16"
)

type calls struct {
	rendered []string // printer per render
	kicks    [][]byte
	kickTo   []string
}

func fake(c *calls, renderErr, kickErr error) *Service {
	return NewServiceWith(Backend{
		Printers: func(context.Context) ([]string, error) { return []string{"Thermal", "Labels"}, nil },
		Render: func(html, printer string, page Page) error {
			c.rendered = append(c.rendered, printer)
			return renderErr
		},
		Kick: func(_ context.Context, printer string, data []byte) error {
			c.kickTo = append(c.kickTo, printer)
			c.kicks = append(c.kicks, data)
			return kickErr
		},
	})
}

func req(html, printer string, drawer bool) map[string]any {
	return map[string]any{"html": html, "printer": printer, "openDrawer": drawer}
}

func TestPrintValidation(t *testing.T) {
	c := &calls{}
	s := fake(c, nil, nil)
	for name, payload := range map[string]any{
		"nil":        nil,
		"empty":      req("", "", false),
		"not string": map[string]any{"html": 5},
		"too long":   req(strings.Repeat("a", maxHTML+1), "", false),
		// JS counts UTF-16 units: an astral char is 2.
		"astral": req(strings.Repeat("😀", maxHTML/2+1), "", false),
	} {
		if got := s.Print(payload); got.Success || got.Error != "invalid receipt" {
			t.Errorf("%s: %+v", name, got)
		}
	}
	if got := s.Print(req(strings.Repeat("a", maxHTML), "", false)); !got.Success {
		t.Errorf("exact limit refused: %+v", got)
	}
	if got := s.Print(req("<p>x</p>", "Nope", true)); got.Error != "unknown printer" {
		t.Errorf("unknown printer: %+v", got)
	}
	if len(c.rendered) != 1 || len(c.kicks) != 0 {
		t.Errorf("rejected requests reached the backend: %+v", c)
	}
}

func TestDrawerOnlyAfterSuccessfulNamedPrint(t *testing.T) {
	c := &calls{}
	s := fake(c, nil, nil)
	if got := s.Print(req("<p>x</p>", "Thermal", true)); !got.Success {
		t.Fatalf("%+v", got)
	}
	want := []byte{0x1b, 0x70, 0x00, 0x19, 0xfa}
	if len(c.kicks) != 1 || !bytes.Equal(c.kicks[0], want) || c.kickTo[0] != "Thermal" {
		t.Errorf("kick: %x to %v", c.kicks, c.kickTo)
	}
	// No printer (system dialog), or drawer not asked, or a truthy non-bool: no kick.
	s.Print(req("<p>x</p>", "", true))
	s.Print(req("<p>x</p>", "Thermal", false))
	s.Print(map[string]any{"html": "<p>x</p>", "printer": "Thermal", "openDrawer": "true"})
	if len(c.kicks) != 1 {
		t.Errorf("unexpected kicks: %d", len(c.kicks))
	}
	// A failed print never opens the drawer.
	c2 := &calls{}
	if got := fake(c2, errors.New("print failed"), nil).Print(req("<p>x</p>", "Thermal", true)); got.Success || got.Error != "print failed" {
		t.Errorf("%+v", got)
	}
	if len(c2.kicks) != 0 {
		t.Error("drawer kicked after failed print")
	}
	if got := fake(&calls{}, nil, errors.New("lp failed")).Print(req("<p>x</p>", "Thermal", true)); got.Success {
		t.Error("kick failure reported as success")
	}
}

func TestInjectCSP(t *testing.T) {
	for in, want := range map[string]string{
		"<!doctype html><html><head><title>x</title></head><body>b</body></html>": "<!doctype html><html><head>" + csp,
		"<!DOCTYPE html><HEAD lang=a><style></style>":                             "<!DOCTYPE html><HEAD lang=a>" + csp,
		"<html><body>b</body></html>":                                             "<html><head>" + csp + "</head><body>",
		"<!doctype html><p>x</p>":                                                 "<!doctype html><head>" + csp + "</head><p>",
		"<p>x</p>":                                                                "<head>" + csp + "</head><p>",
	} {
		if got := InjectCSP(in); !strings.HasPrefix(got, want) {
			t.Errorf("%q -> %q", in, got)
		}
	}
	// A header-like word that is not the head tag is left alone.
	if got := InjectCSP("<p>x</p><header>h</header>"); !strings.HasPrefix(got, "<head>") {
		t.Errorf("header tag mistaken for head: %q", got)
	}
}

func TestRenderGetsPolicyAndRollPad(t *testing.T) {
	var got string
	s := NewServiceWith(Backend{
		Printers: func(context.Context) ([]string, error) { return nil, nil },
		Render:   func(html, _ string, _ Page) error { got = html; return nil },
	})
	s.Print(req("<p>x</p>", "", false))
	if !strings.Contains(got, "Content-Security-Policy") {
		t.Errorf("no CSP: %q", got)
	}
	for css, pad := range map[string]float64{
		"@page{size:50mm 30mm}": 0.5, "@page{size:A4}": 0, "@page{size:80mm auto}": 0, "": 0,
	} {
		if p := ParsePage(css).pad(); p != pad {
			t.Errorf("%q pad %v", css, p)
		}
	}
}

func TestPrinters(t *testing.T) {
	c := &calls{}
	if got := fake(c, nil, nil).Printers(); !slices.Equal(got, []string{"Thermal", "Labels"}) {
		t.Errorf("%v", got)
	}
	s := NewServiceWith(Backend{Printers: func(context.Context) ([]string, error) { return nil, errors.New("x") }})
	if got := s.Printers(); got == nil || len(got) != 0 {
		t.Errorf("want empty non-nil, got %#v", got)
	}
}

func TestParsePage(t *testing.T) {
	near := func(a, b float64) bool { return a-b < 0.01 && b-a < 0.01 }
	for _, tc := range []struct {
		css  string
		w, h float64
	}{
		{"@page { size: 80mm auto; margin: 0; }", 80, 0},
		{"@page{size:50mm 30mm;margin:0}", 50, 30},
		{"@page{size:A4;margin:0}", 210, 297},
		{"@page { size: a4 landscape }", 297, 210},
		{"@page{size:3in 2in}", 76.2, 50.8},
		{"<style>body{}</style>", 80, 0},
		{"@page{size:evil 1mm}", 80, 0},
		{"@page{size:5mm 5mm}", 80, 0},
		{"@page{size:80mm 99999mm}", 80, 0},
	} {
		if p := ParsePage(tc.css); !near(p.W, tc.w) || !near(p.H, tc.h) {
			t.Errorf("%q: %+v", tc.css, p)
		}
	}
}

// Port of electron/__tests__/winRawPrint.test.js.
func TestWinRawCommand(t *testing.T) {
	file, args, env := WinRawCommand("Evil'; calc #", []byte{0x1b, 0x70, 0x00}, []string{"A=1"})
	if file != "powershell.exe" {
		t.Errorf("file %q", file)
	}
	if !slices.Contains(env, "A=1") || !slices.Contains(env, "STOREOS_PRINTER=Evil'; calc #") {
		t.Errorf("env %v", env)
	}
	var data string
	for _, e := range env {
		if v, ok := strings.CutPrefix(e, "STOREOS_RAW_DATA="); ok {
			data = v
		}
	}
	if raw, err := base64.StdEncoding.DecodeString(data); err != nil || !bytes.Equal(raw, []byte{0x1b, 0x70, 0x00}) {
		t.Errorf("data %q", data)
	}
	enc, _ := base64.StdEncoding.DecodeString(args[len(args)-1])
	units := make([]uint16, len(enc)/2)
	for i := range units {
		units[i] = uint16(enc[2*i]) | uint16(enc[2*i+1])<<8
	}
	script := string(utf16.Decode(units))
	if strings.Contains(script, "calc") || !strings.Contains(script, "WritePrinter") {
		t.Error("script has the printer name, or lacks WritePrinter")
	}
}

// The script must stay a literal copy of the one Electron ships (skipped once Electron is gone).
func TestWinRawScriptMatchesElectron(t *testing.T) {
	js, err := os.ReadFile("../../electron/winRawPrint.js")
	if err != nil {
		t.Skip("electron/winRawPrint.js is gone")
	}
	m := regexp.MustCompile("(?s)PS_SCRIPT = `(.*?)`;").FindSubmatch(js)
	if m == nil || string(m[1]) != winRawScript {
		t.Error("winrawprint.ps1 differs from electron/winRawPrint.js")
	}
}

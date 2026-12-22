package printing

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"math"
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
	want := "<!doctype html><html><head>" + csp
	for _, in := range []string{
		"<!--<head>--><p>x</p>",
		`<img src="https://x/?<head>">`,
		`<p title="<head>">x</p>`,
		`<head data-x=">"><script>1</script>`,
		"<!doctype html><html><head></head><body>b</body></html>",
		"",
	} {
		if got := InjectCSP(in); !strings.HasPrefix(got, want) || !strings.HasSuffix(got, in) {
			t.Errorf("%q -> %q", in, got)
		}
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
		"@page{size:50mm 30mm}": 0.5, "@page{size:A4}": 0, "@page{size:210mm 297mm}": 0, "@page{size:100mm 140mm}": 0.5, "@page{size:80mm auto}": 0, "": 0,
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

func TestPaper(t *testing.T) {
	for _, c := range []struct {
		name      string
		page      Page
		px        float64
		w, h      float64
		landscape bool
	}{
		{"short receipt is a portrait roll", Page{W: 80}, 100, 80, 81, false},
		{"long receipt follows the content", Page{W: 80}, 960, 80, 254 + 2, false},
		{"roll label gets the pad", Page{W: 50, H: 30}, 0, 30.5, 50, true},
		{"tall roll label", Page{W: 30, H: 50}, 0, 30, 50.5, false},
		{"A4 sheet, no pad", Page{W: 210, H: 297, Named: true}, 0, 210, 297, false},
		{"A4 landscape", Page{W: 297, H: 210, Named: true}, 0, 210, 297, true},
	} {
		w, h, l := c.page.Paper(c.px)
		if math.Abs(w-c.w) > 0.01 || math.Abs(h-c.h) > 0.01 || l != c.landscape {
			t.Errorf("%s: got %.2f x %.2f landscape=%v, want %.2f x %.2f landscape=%v", c.name, w, h, l, c.w, c.h, c.landscape)
		}
	}
}

func TestPrintNavAllowed(t *testing.T) {
	for uri, want := range map[string]bool{
		"about:blank":                           true,
		"data:text/html;charset=utf-8,<p>x</p>": true,
		"DATA:text/html;base64,AAAA":            true,
		"https://example.com/":                  false,
		"http://wails.localhost/":               false,
		"file:///C:/Windows/win.ini":            false,
		"javascript:alert(1)":                   false,
		"data:application/pdf;base64,AAAA":      false,
		"":                                      false,
	} {
		if got := printNavAllowed(uri); got != want {
			t.Errorf("printNavAllowed(%q) = %v, want %v", uri, got, want)
		}
	}
}

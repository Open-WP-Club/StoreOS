//go:build darwin

package printing

import (
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"testing"
)

// The native print needs the main thread's run loop; go test has none, so pump it here.
func init() { runtime.LockOSThread() }

func TestMain(m *testing.M) {
	go func() { os.Exit(m.Run()) }()
	runApp()
}

func pdf(t *testing.T, html string) (info, text string) {
	t.Helper()
	for _, tool := range []string{"pdfinfo", "pdftotext"} {
		if _, err := exec.LookPath(tool); err != nil {
			t.Skip(tool + " not installed")
		}
	}
	out := filepath.Join(t.TempDir(), "out.pdf")
	// Always to a file: nothing here reaches a real printer.
	if err := renderDarwin(InjectCSP(html), "", out, ParsePage(html)); err != nil {
		t.Fatal(err)
	}
	i, err := exec.Command("pdfinfo", out).Output()
	if err != nil {
		t.Fatal(err)
	}
	x, err := exec.Command("pdftotext", "-layout", out, "-").Output()
	if err != nil {
		t.Fatal(err)
	}
	return string(i), string(x)
}

func TestRenderReceiptToPDF(t *testing.T) {
	html := `<!doctype html><meta charset="utf-8"><style>@page{size:80mm auto;margin:0}
body{width:72mm;margin:0 auto;padding:4mm 0;font:12px monospace;background:#f00}</style>
<body><p>Касова бележка 42</p><script>document.body.innerHTML='SCRIPT-RAN'</script>
<a href="https://example.invalid/x">link</a></body>`
	info, text := pdf(t, html)
	if !strings.Contains(info, "Pages:           1") {
		t.Errorf("pages: %s", info)
	}
	if m := regexp.MustCompile(`Page size:\s+(\d+\.?\d*) x (\d+\.?\d*)`).FindStringSubmatch(info); m == nil ||
		!strings.HasPrefix(m[1], "226.7") { // 80 mm = 226.77 pt
		t.Errorf("width not 80mm: %s", info)
	} else if h, _ := strconv.ParseFloat(m[2], 64); h < 226.77 || h > 240 { // portrait, a little over 80 mm
		t.Errorf("short receipt not a portrait roll: %s", info)
	}
	if !strings.Contains(text, "Касова бележка 42") || strings.Contains(text, "SCRIPT-RAN") {
		t.Errorf("text: %q", text)
	}
}

func TestRenderLabelsToPDF(t *testing.T) {
	label := `<div style="width:50mm;height:30mm;page-break-after:always">Етикет</div>`
	html := `<!doctype html><meta charset="utf-8"><style>@page{size:50mm 30mm;margin:0}body{margin:0}</style><body>` +
		strings.Repeat(label, 3)
	info, _ := pdf(t, html)
	// 50x30 mm, landscape; the page is 0.5 mm taller on purpose (see printing_darwin.m).
	if !strings.Contains(info, "Pages:           3") || !strings.Contains(info, "141.732 x 86.4567") {
		t.Errorf("labels: %s", info)
	}
}

func TestUnknownPrinterNeverPrints(t *testing.T) {
	if err := renderDarwin("<p>x</p>", "No Such Printer 123", "", defaultPage); err == nil || err.Error() != "unknown printer" {
		t.Errorf("err %v", err)
	}
}

func TestShortReceiptStaysPortrait(t *testing.T) {
	html := `<!doctype html><meta charset="utf-8"><style>@page{size:80mm auto;margin:0}body{margin:0}</style><body>Hi`
	info, _ := pdf(t, html)
	if m := regexp.MustCompile(`Page size:\s+226\.772 x (\d+\.?\d*)`).FindStringSubmatch(info); m == nil {
		t.Errorf("not 80 mm wide portrait: %s", info)
	} else if h, _ := strconv.ParseFloat(m[1], 64); h < 226.77 {
		t.Errorf("landscape: %s", info)
	}
}

func TestA4SheetHasNoPad(t *testing.T) {
	html := `<!doctype html><meta charset="utf-8"><style>@page{size:A4;margin:0}body{margin:0}</style><body>Hi`
	info, _ := pdf(t, html)
	if !strings.Contains(info, "595 x 842 pts (A4)") {
		t.Errorf("A4 padded or rotated: %s", info)
	}
}

package app

import (
	"os"
	"reflect"
	"strings"
	"testing"
)

// root is the repository root, seen from this package's directory (where go test runs).
const root = "../../"

// main.go embeds package.json and hands it to Run; the tests read the same file.
func TestMain(m *testing.M) {
	raw, err := os.ReadFile(root + "package.json")
	if err != nil {
		panic(err)
	}
	packageJSON = raw
	os.Exit(m.Run())
}

// The page calls bound methods by Wails' name for them (package path + type). Moving this
// package or renaming App changes it: src/platform/wails.ts must use the same prefix.
func TestBindingPrefix(t *testing.T) {
	typ := reflect.TypeOf(App{})
	if got := typ.PkgPath() + "." + typ.Name() + "."; got != BindingPrefix {
		t.Fatalf("Wails binds App as %q, BindingPrefix is %q", got, BindingPrefix)
	}
	b, err := os.ReadFile(root + "src/platform/wails.ts")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(b), "'"+BindingPrefix+"'") {
		t.Errorf("src/platform/wails.ts does not call %q<Method>", BindingPrefix)
	}
}

func TestProductName(t *testing.T) {
	if productName() == "" {
		t.Fatal("productName is empty: window title, menu and Linux app id would be wrong")
	}
	// Not derived from package.json any more: its build section is gone.
	if strings.Contains(string(packageJSON), `"productName"`) {
		t.Error("package.json carries a productName again; productNameValue is the source")
	}
}

func TestProductNameMatchesPackaging(t *testing.T) {
	for _, f := range []string{
		"build/darwin/Info.plist", "build/linux/storeos.desktop", "build/linux/nfpm/nfpm.yaml",
		"build/windows/info.json", "build/windows/nsis/wails_tools.nsh",
		"scripts/package.sh", "scripts/wails.sh",
	} {
		b, err := os.ReadFile(root + f)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(b), productName()) {
			t.Errorf("%s does not contain the product name %q", f, productName())
		}
	}
}

// The Vite config lives in config/: a vite build without `-c config/vite.config.ts` skips the CSP
// plugin and leaves the placeholder, i.e. a page with no Content-Security-Policy. dist/ is what
// main.go embeds, so this checks the build Go is about to ship.
func TestBuiltPageHasCSP(t *testing.T) {
	b, err := os.ReadFile(root + "dist/index.html")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(string(b), "Content-Security-Policy") || strings.Contains(string(b), "__CSP__") {
		t.Fatal("dist/index.html has no CSP: build with `pnpm run build` (vite -c config/vite.config.ts)")
	}
}

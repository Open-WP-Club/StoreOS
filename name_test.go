package main

import (
	"os"
	"strings"
	"testing"
)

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
		b, err := os.ReadFile(f)
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(b), productName()) {
			t.Errorf("%s does not contain the product name %q", f, productName())
		}
	}
}

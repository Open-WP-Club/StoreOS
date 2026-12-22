package app

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
)

// isolateConfig points os.UserConfigDir at a temp dir so no test touches the real settings.
func isolateConfig(t *testing.T) string {
	t.Helper()
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(home, ".config"))
	t.Setenv("AppData", filepath.Join(home, "AppData"))
	return home
}

func TestSaveWithoutChosenFolderFails(t *testing.T) {
	isolateConfig(t)
	a := &App{}
	if r := a.SaveReport("sales.csv", []byte("a,b")); r.Success || r.Error == "" {
		t.Errorf("report saved without a folder: %+v", r)
	}
	if r := a.SaveBackup("storeos-backup-20260101-1000.json", "{}", 5); r.Success || r.Error == "" {
		t.Errorf("backup saved without a folder: %+v", r)
	}
	if r := a.ReadLatestBackup(); r.Success || r.Error == "" {
		t.Errorf("read backup without a folder: %+v", r)
	}
	if a.ReportsDir() != "" || a.BackupsDir() != "" {
		t.Error("folders must start empty")
	}
}

func TestSaveReportBoundMethod(t *testing.T) {
	isolateConfig(t)
	dir := t.TempDir()
	if err := reportFolder().SetDir(dir); err != nil {
		t.Fatal(err)
	}
	a := &App{}
	if a.ReportsDir() != dir || a.BackupsDir() != "" {
		t.Fatalf("folders mixed up: %q %q", a.ReportsDir(), a.BackupsDir())
	}
	r := a.SaveReport("sales.csv", []byte("a,b"))
	if !r.Success || r.Path != filepath.Join(dir, "sales.csv") {
		t.Fatalf("%+v", r)
	}
	if got, _ := os.ReadFile(r.Path); string(got) != "a,b" {
		t.Errorf("file holds %q", got)
	}
	for _, name := range []string{"../evil.csv", "/etc/passwd.csv", "a/b.csv", "x.exe", "..csv", ".csv", ""} {
		if r := a.SaveReport(name, []byte("x")); r.Success || r.Path != "" {
			t.Errorf("%q accepted: %+v", name, r)
		}
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Errorf("unexpected files in the report folder: %v", entries)
	}
}

func TestSaveBackupKeepAndRoundTrip(t *testing.T) {
	isolateConfig(t)
	dir := t.TempDir()
	if err := backupFolder().SetDir(dir); err != nil {
		t.Fatal(err)
	}
	a := &App{}
	for _, day := range []string{"01", "02", "03"} {
		r := a.SaveBackup("storeos-backup-202601"+day+"-1000.json", "data"+day, 2)
		if !r.Success {
			t.Fatalf("%+v", r)
		}
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 2 {
		t.Errorf("keep=2 left %d files", len(entries))
	}
	got := a.ReadLatestBackup()
	if !got.Success || got.Data != "data03" || got.Name != "storeos-backup-20260103-1000.json" {
		t.Errorf("latest: %+v", got)
	}
	if r := a.SaveBackup("../escape.json", "x", 2); r.Success {
		t.Error("path traversal accepted for a backup")
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(dir), "escape.json")); err == nil {
		t.Error("backup escaped the folder")
	}
}

// A huge or non-finite keep from the page must never delete the fresh backup.
func TestSaveBackupKeepFromPageIsSafe(t *testing.T) {
	for name, keep := range map[string]float64{
		"huge": 1e300, "fraction": 2.9,
	} {
		isolateConfig(t)
		dir := t.TempDir()
		_ = backupFolder().SetDir(dir)
		a := &App{}
		a.SaveBackup("storeos-backup-20260101-1000.json", "old", 10)
		r := a.SaveBackup("storeos-backup-20260102-1000.json", "new", keep)
		if !r.Success {
			t.Fatalf("%s: %+v", name, r)
		}
		if got := a.ReadLatestBackup(); got.Data != "new" {
			t.Errorf("%s: latest backup lost: %+v", name, got)
		}
	}
}

func TestUnreadableFolderSettingIsIgnored(t *testing.T) {
	home := isolateConfig(t)
	// os.UserConfigDir differs per OS; ask for the same path the code uses.
	cfg, err := os.UserConfigDir()
	if err != nil || !strings.HasPrefix(cfg, home) {
		t.Skipf("config dir %q not under the temp home", cfg)
	}
	path := reportFolder().ConfigFile
	_ = os.MkdirAll(filepath.Dir(path), 0o700)
	for _, content := range []string{"not json", `{"dir":"relative/path"}`, `{"dir":""}`} {
		_ = os.WriteFile(path, []byte(content), 0o600)
		if got := (&App{}).ReportsDir(); got != "" {
			t.Errorf("%q gave folder %q", content, got)
		}
		if r := (&App{}).SaveReport("a.csv", nil); r.Success {
			t.Errorf("%q: saved into a bad folder", content)
		}
	}
}

func TestResultShape(t *testing.T) {
	ok, _ := json.Marshal(result("/x/y.csv", nil))
	if string(ok) != `{"success":true,"path":"/x/y.csv"}` {
		t.Errorf("%s", ok)
	}
	bad, _ := json.Marshal(result("/ignored", os.ErrPermission))
	if strings.Contains(string(bad), `"success":true`) || strings.Contains(string(bad), "/ignored") ||
		!strings.Contains(string(bad), `"error"`) {
		t.Errorf("%s", bad)
	}
}

func TestOpenWpAdminRefusesBeforeOpening(t *testing.T) {
	// application.Get() is nil in tests: a refused link must return false without reaching it.
	for _, raw := range []string{"", "javascript:alert(1)", "http://example.com/wp-admin", "file:///etc/passwd",
		"mailto:a@b.c", "https://", "http://localhost.evil.com/wp-admin", "http://user@evil.com"} {
		if (&App{}).OpenWpAdmin(raw) {
			t.Errorf("%q opened", raw)
		}
	}
}

func TestShowNotificationWithoutServiceDropsSilently(t *testing.T) {
	a := &App{} // notifier never started (e.g. `go run`)
	a.ShowNotification(map[string]any{"title": "Нова поръчка", "body": "#1"})
	a.ShowNotification(nil)
	a.ShowNotification("not a map")
}

func TestNavDecideRefusesWithoutApp(t *testing.T) {
	const scheme, host = "wails", "localhost"
	if !navDecide("wails://localhost/index.html", scheme, host) || !navDecide("about:blank", scheme, host) {
		t.Error("own origin refused")
	}
	for _, raw := range []string{"https://evil.com/", "http://evil.com/", "javascript:alert(1)",
		"wails://evil/", "wails://user@localhost/", "file:///etc/passwd", "wails://localhost.evil.com/"} {
		if navDecide(raw, scheme, host) {
			t.Errorf("%q allowed to load in the window", raw)
		}
	}
}

func TestUpdaterBoundMethodsWhenDisabled(t *testing.T) {
	a := &App{} // updates == nil: dev builds
	st := a.UpdaterGetState()
	if st.Status != "disabled" || st.CurrentVersion != appVersion() {
		t.Errorf("%+v", st)
	}
	a.UpdaterCheck()
	a.UpdaterDownload()
	a.UpdaterInstall() // none of them may panic or start anything
}

func TestAppVersionIsEmbeddedSemver(t *testing.T) {
	v := appVersion()
	if !regexp.MustCompile(`^\d+\.\d+\.\d+(-[\w.]+)?$`).MatchString(v) {
		t.Errorf("version %q", v)
	}
	raw, err := os.ReadFile(root + "package.json")
	if err != nil {
		t.Fatal(err)
	}
	var pkg struct{ Version string }
	_ = json.Unmarshal(raw, &pkg)
	if pkg.Version != v {
		t.Errorf("embedded %q, package.json %q", v, pkg.Version)
	}
}

func TestProxyRequestBodyLimit(t *testing.T) {
	store := httptest.NewTLSServer(http.HandlerFunc(func(rw http.ResponseWriter, _ *http.Request) {
		t.Error("oversized request reached the store")
	}))
	defer store.Close()
	w := proxyCall(store.Client().Transport, http.MethodPost, store.URL+"/x", strings.Repeat("a", maxRuntimeBody+1))
	if w.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("status %d", w.Code)
	}
	if w.Header().Get("Cache-Control") != "no-store" {
		t.Error("error response is cacheable")
	}
}

func TestGuardRejectsBadChunksAndOversize(t *testing.T) {
	handler := blockBrowserCalls(http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
		t.Error("bad upload reached Wails")
	}))
	send := func(body string, h map[string]string) int {
		r := httptest.NewRequest(http.MethodPost, "/wails/runtime", strings.NewReader(body))
		for k, v := range h {
			r.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w.Code
	}
	for name, h := range map[string]map[string]string{
		"no index":       {"x-wails-chunk-id": "a", "x-wails-chunk-total": "2"},
		"no total":       {"x-wails-chunk-id": "a", "x-wails-chunk-index": "0"},
		"zero total":     {"x-wails-chunk-id": "a", "x-wails-chunk-index": "0", "x-wails-chunk-total": "0"},
		"too many":       {"x-wails-chunk-id": "a", "x-wails-chunk-index": "0", "x-wails-chunk-total": strconv.Itoa(maxChunks + 1)},
		"index past end": {"x-wails-chunk-id": "a", "x-wails-chunk-index": "2", "x-wails-chunk-total": "2"},
		"negative index": {"x-wails-chunk-id": "a", "x-wails-chunk-index": "-1", "x-wails-chunk-total": "2"},
	} {
		if code := send("x", h); code != http.StatusUnprocessableEntity {
			t.Errorf("%s: status %d", name, code)
		}
	}
	if code := send(strings.Repeat("a", maxRuntimeBody+1), nil); code != http.StatusRequestEntityTooLarge {
		t.Errorf("oversized body: status %d", code)
	}
	// Chunks that add up past the limit are dropped, not buffered forever.
	half := strings.Repeat("a", maxRuntimeBody/2+1)
	h := func(i string) map[string]string {
		return map[string]string{"x-wails-chunk-id": "big", "x-wails-chunk-index": i, "x-wails-chunk-total": "3"}
	}
	if code := send(half, h("0")); code != http.StatusOK {
		t.Errorf("first half: %d", code)
	}
	if code := send(half, h("1")); code != http.StatusUnprocessableEntity {
		t.Errorf("over the total limit: %d", code)
	}
}

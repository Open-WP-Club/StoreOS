package app

import (
	"bytes"
	"context"
	"encoding/hex"
	"encoding/json"
	"errors"
	"log"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"testing"
	"testing/fstest"
	"time"

	"github.com/Open-WP-Club/StoreOS/internal/mcp"
)

// fakeMcp is every outside dependency of mcpControl: dialogs, events, notifications, the
// keychain and the clock. No real dialog, keychain or network beyond loopback.
type fakeMcp struct {
	mu       sync.Mutex
	answer   func(d mcpDialog) (bool, bool) // (answer, answered); answered=false: dialog left open
	dialogs  []mcpDialog
	events   []string // name + " " + JSON
	notes    []string
	clock    time.Time
	path     string
	logs     bytes.Buffer
	marks    map[string]bool // the fake keychain's revocation marks
	stores   string          // answer to stores/stores.all relay calls ("": no answer)
	respond  func(id, data string)
	marksErr error
}

func (f *fakeMcp) setAnswer(fn func(mcpDialog) (bool, bool)) {
	f.mu.Lock()
	f.answer = fn
	f.mu.Unlock()
}

func (f *fakeMcp) allow(v bool) { f.setAnswer(func(mcpDialog) (bool, bool) { return v, true }) }

func (f *fakeMcp) dialogCount() int {
	f.mu.Lock()
	defer f.mu.Unlock()
	return len(f.dialogs)
}

func (f *fakeMcp) lastDialog() mcpDialog {
	f.mu.Lock()
	defer f.mu.Unlock()
	if len(f.dialogs) == 0 {
		return mcpDialog{}
	}
	return f.dialogs[len(f.dialogs)-1]
}

func (f *fakeMcp) advance(d time.Duration) {
	f.mu.Lock()
	f.clock = f.clock.Add(d)
	f.mu.Unlock()
}

// everything the page or the OS could see: events, notifications, dialogs, logs.
func (f *fakeMcp) visible() string {
	f.mu.Lock()
	defer f.mu.Unlock()
	raw, _ := json.Marshal(f.dialogs)
	return strings.Join(f.events, "\n") + strings.Join(f.notes, "\n") + string(raw) + f.logs.String()
}

func fakeEncrypt(s string) (string, error) { return "enc:" + hex.EncodeToString([]byte(s)), nil }
func fakeDecrypt(s string) (string, error) {
	h, ok := strings.CutPrefix(s, "enc:")
	if !ok {
		return "", errors.New("bad ciphertext")
	}
	b, err := hex.DecodeString(h)
	return string(b), err
}

func (f *fakeMcp) deps() mcpDeps {
	return mcpDeps{
		path: f.path,
		ask: func(d mcpDialog, answer func(bool)) {
			f.mu.Lock()
			f.dialogs = append(f.dialogs, d)
			fn := f.answer
			f.mu.Unlock()
			if fn == nil {
				answer(false)
				return
			}
			if v, ok := fn(d); ok {
				answer(v)
			}
		},
		emit: func(name string, data any) {
			raw, _ := json.Marshal(data)
			f.mu.Lock()
			f.events = append(f.events, name+" "+string(raw))
			stores, respond := f.stores, f.respond
			f.mu.Unlock()
			if req, ok := data.(mcp.RelayRequest); ok && stores != "" && respond != nil &&
				(req.Op == mcp.OpStores || req.Op == mcp.OpStoresAll) {
				go respond(req.ID, stores)
			}
		},
		notify: func(title, body string) {
			f.mu.Lock()
			f.notes = append(f.notes, title+": "+body)
			f.mu.Unlock()
		},
		encrypt:  fakeEncrypt,
		decrypt:  fakeDecrypt,
		newToken: mcp.NewToken,
		now: func() time.Time {
			f.mu.Lock()
			defer f.mu.Unlock()
			return f.clock
		},
		revoke: func(name string) error {
			f.mu.Lock()
			defer f.mu.Unlock()
			if f.marks == nil {
				f.marks = map[string]bool{}
			}
			f.marks[name] = true
			return nil
		},
		revoked: func(name string) (bool, error) {
			f.mu.Lock()
			defer f.mu.Unlock()
			if f.marksErr != nil {
				return false, f.marksErr
			}
			return f.marks[name], nil
		},
		execPath: "/Applications/StoreOS.app/Contents/MacOS/StoreOS",
		version:  "test",
	}
}

func newMcpTestApp(t *testing.T) (*App, *fakeMcp) {
	t.Helper()
	isolateConfig(t)
	f := &fakeMcp{clock: time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC), path: filepath.Join(t.TempDir(), "mcp.json"),
		stores: `[{"id":"s1","name":"Shop One","url":"https://s1.example"},{"id":"s2","name":"Two","url":"https://s2.example"},{"id":"s3","name":"Three","url":"https://s3.example"}]`}
	prev := log.Writer()
	log.SetOutput(&f.logs)
	t.Cleanup(func() { log.SetOutput(prev) })
	return relaunch(t, f), f
}

// relaunch builds a new control from the same mcp.json, as after an app restart.
func relaunch(t *testing.T, f *fakeMcp) *App {
	t.Helper()
	c := newMcpControl(f.deps())
	c.dialogTimeout = 2 * time.Second
	f.mu.Lock()
	f.respond = func(id, data string) { c.relay.Respond(id, true, data, "") }
	f.mu.Unlock()
	a := &App{mcp: c}
	t.Cleanup(func() { c.server.Stop("test") })
	return a
}

// ping calls the running server with a token and returns the HTTP status (0: not reachable).
func ping(port int, token string) int {
	req, _ := http.NewRequest("POST", "http://127.0.0.1:"+strconv.Itoa(port)+"/mcp",
		strings.NewReader(`{"jsonrpc":"2.0","id":1,"method":"ping"}`))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	client := &http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	resp, err := client.Do(req)
	if err != nil {
		return 0
	}
	resp.Body.Close()
	return resp.StatusCode
}

func enabled(t *testing.T, a *App, f *fakeMcp) (McpStatus, string) {
	t.Helper()
	f.allow(true)
	st, err := a.McpEnable("en")
	if err != nil || !st.Running {
		t.Fatalf("enable: %+v %v", st, err)
	}
	f.advance(time.Minute) // past any cooldown
	tok, err := a.McpToken("en")
	if err != nil || len(tok) < 32 {
		t.Fatalf("token: %q %v", tok, err)
	}
	return st, tok
}

func configure(t *testing.T, a *App, f *fakeMcp, cfg mcp.Config) {
	t.Helper()
	f.allow(true)
	if _, err := a.McpConfigure(cfg, "en"); err != nil {
		t.Fatal(err)
	}
	f.advance(time.Minute)
}

func readSaved(t *testing.T, f *fakeMcp) string {
	t.Helper()
	raw, _ := os.ReadFile(f.path)
	return string(raw)
}

func TestEnableRequiresConfirmation(t *testing.T) {
	a, f := newMcpTestApp(t)
	// No answer handler: refused.
	if st, err := a.McpEnable("en"); err == nil || st.Running {
		t.Fatalf("enabled without a yes: %+v", st)
	}
	f.advance(time.Minute)
	f.allow(false)
	if st, err := a.McpEnable("en"); err == nil || st.Running {
		t.Fatalf("enabled after Cancel: %+v", st)
	}
	// A dialog left open past the timeout is a refusal; a later click changes nothing.
	f.advance(time.Minute)
	a.mcp.dialogTimeout = 20 * time.Millisecond
	late := make(chan func(bool), 1)
	a.mcp.d.ask = func(d mcpDialog, answer func(bool)) { late <- answer }
	if st, err := a.McpEnable("en"); err == nil || st.Running {
		t.Fatalf("enabled after a timeout: %+v", st)
	}
	(<-late)(true)
	if a.McpStatus().Running {
		t.Fatal("late click enabled MCP")
	}
	if f.dialogCount() != 2 {
		t.Fatalf("dialogs %d", f.dialogCount())
	}
	// The dialog's default is Cancel and it lists what is being allowed.
	d := f.lastDialog()
	if d.Cancel != "Cancel" || d.Allow != "Turn on" || !strings.Contains(d.Message, "Allowed stores: 0") {
		t.Fatalf("%+v", d)
	}
}

func TestDialogsOneAtATimeAndCooldown(t *testing.T) {
	a, f := newMcpTestApp(t)
	open := make(chan func(bool), 1)
	a.mcp.d.ask = func(d mcpDialog, answer func(bool)) { open <- answer }
	done := make(chan error, 1)
	go func() { _, err := a.McpEnable("en"); done <- err }()
	answer := <-open
	// While one dialog is open the page cannot raise another.
	if _, err := a.McpEnable("en"); !errors.Is(err, errMcpBusy) {
		t.Fatalf("second dialog: %v", err)
	}
	if _, err := a.McpToken("en"); err != nil {
		t.Fatal(err) // stopped: "" without a dialog
	}
	answer(false)
	if err := <-done; !errors.Is(err, errMcpDeclined) {
		t.Fatal(err)
	}
	// After a refusal the page has to wait before asking again.
	if _, err := a.McpEnable("en"); !errors.Is(err, errMcpBusy) {
		t.Fatalf("no cooldown: %v", err)
	}
	f.advance(mcpCooldown + time.Second)
	a.mcp.d.ask = f.deps().ask
	f.allow(true)
	if st, err := a.McpEnable("en"); err != nil || !st.Running {
		t.Fatalf("%+v %v", st, err)
	}
}

func TestChangeDuringDialogVoidsApproval(t *testing.T) {
	a, f := newMcpTestApp(t)
	open := make(chan func(bool), 1)
	a.mcp.d.ask = func(d mcpDialog, answer func(bool)) { open <- answer }
	done := make(chan error, 1)
	go func() { _, err := a.McpEnable("en"); done <- err }()
	answer := <-open
	a.McpDisable() // e.g. the kill switch while the dialog is open
	answer(true)
	if err := <-done; !errors.Is(err, errMcpChanged) {
		t.Fatalf("approval after a change: %v", err)
	}
	if a.McpStatus().Running {
		t.Fatal("running")
	}
	_ = f
}

func TestConfigureWideningAsksNarrowingDoesNot(t *testing.T) {
	a, f := newMcpTestApp(t)
	base := mcp.Config{StoreIDs: []string{"s1"}, IdleMinutes: 30}
	configure(t, a, f, base)
	freePort := func() int {
		l, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		defer l.Close()
		return l.Addr().(*net.TCPAddr).Port
	}()
	widen := map[string]mcp.Config{
		"store":  {StoreIDs: []string{"s1", "s2"}, IdleMinutes: 30},
		"pii":    {StoreIDs: []string{"s1"}, ShowPersonalData: true, IdleMinutes: 30},
		"writes": {StoreIDs: []string{"s1"}, AllowWrites: true, IdleMinutes: 30},
		"launch": {StoreIDs: []string{"s1"}, StartAtLaunch: true, IdleMinutes: 30},
		"port":   {StoreIDs: []string{"s1"}, Port: freePort, IdleMinutes: 30},
		"idle":   {StoreIDs: []string{"s1"}, IdleMinutes: 31},
	}
	for name, cfg := range widen {
		before := f.dialogCount()
		f.allow(false)
		if _, err := a.McpConfigure(cfg, "en"); err == nil {
			t.Errorf("%s: applied without a yes", name)
		}
		if f.dialogCount() != before+1 {
			t.Errorf("%s: no dialog", name)
		}
		got := a.McpStatus().Config
		if len(got.StoreIDs) != 1 || got.ShowPersonalData || got.AllowWrites || got.StartAtLaunch || got.Port != 0 || got.IdleMinutes != 30 {
			t.Errorf("%s: config changed after Cancel: %+v", name, got)
		}
		if saved := mcp.LoadSaved(f.path).Config; len(saved.StoreIDs) != 1 || saved.AllowWrites {
			t.Errorf("%s: file changed after Cancel: %+v", name, saved)
		}
		if d := f.lastDialog(); name == "port" && !strings.Contains(d.Message, "weaker") {
			t.Errorf("fixed port dialog does not warn: %q", d.Message)
		}
		if d := f.lastDialog(); name == "idle" && !strings.Contains(d.Message, "31 minutes without use (was 30)") {
			t.Errorf("idle dialog: %q", d.Message)
		}
		f.advance(time.Minute)
	}
	// Widen everything at once, approved.
	wide := mcp.Config{StoreIDs: []string{"s1", "s2"}, ShowPersonalData: true, AllowWrites: true, IdleMinutes: 30}
	configure(t, a, f, wide)
	if got := mcp.LoadSaved(f.path).Config; len(got.StoreIDs) != 2 || !got.AllowWrites || !got.ShowPersonalData {
		t.Fatalf("not saved: %+v", got)
	}
	// Narrowing applies at once, without a dialog.
	before := f.dialogCount()
	f.setAnswer(nil)
	for _, cfg := range []mcp.Config{
		{StoreIDs: []string{"s2"}, ShowPersonalData: true, AllowWrites: true, IdleMinutes: 30},
		{StoreIDs: []string{"s2"}, AllowWrites: true, IdleMinutes: 30},
		{StoreIDs: []string{"s2"}, IdleMinutes: 10},
		{IdleMinutes: 10},
	} {
		st, err := a.McpConfigure(cfg, "en")
		if err != nil || len(st.Config.StoreIDs) != len(cfg.StoreIDs) {
			t.Fatalf("narrowing %+v: %+v %v", cfg, st.Config, err)
		}
	}
	if f.dialogCount() != before {
		t.Fatal("narrowing asked")
	}
	// The page's values are normalized: bad port and idle never reach the file. A longer idle
	// time is wider access, so it asks.
	f.allow(true)
	if st, _ := a.McpConfigure(mcp.Config{Port: 80, IdleMinutes: 100000}, "en"); st.Config.Port != 0 || st.Config.IdleMinutes != 240 {
		t.Fatalf("%+v", st.Config)
	}
	if f.dialogCount() != before+1 || !strings.Contains(f.lastDialog().Message, "240 minutes without use (was 10)") {
		t.Fatalf("longer idle did not ask: %q", f.lastDialog().Message)
	}
}

func TestSessionTokenNotPersisted(t *testing.T) {
	a, f := newMcpTestApp(t)
	_, tok := enabled(t, a, f)
	if s := readSaved(t, f); strings.Contains(s, "token_enc") || strings.Contains(s, tok) {
		t.Fatalf("session token saved: %s", s)
	}
	// Lock ends a session token: AutoStart cannot bring it back.
	a.McpLocked()
	if st := a.McpAutoStart(); st.Running {
		t.Fatal("session restarted without a dialog")
	}
	if a.mcp.token != "" {
		t.Fatal("session token kept after stop")
	}
}

func TestDisableRevokesToken(t *testing.T) {
	a, f := newMcpTestApp(t)
	configure(t, a, f, mcp.Config{StartAtLaunch: true, IdleMinutes: 30})
	st, tok := enabled(t, a, f)
	if s := readSaved(t, f); !strings.Contains(s, "token_enc") || strings.Contains(s, tok) {
		t.Fatalf("saved token missing or in plaintext: %s", s)
	}
	if code := ping(st.Port, tok); code != 200 {
		t.Fatalf("ping %d", code)
	}
	if st := a.McpDisable(); st.Running || st.StopReason != "disabled" {
		t.Fatalf("%+v", st)
	}
	if s := readSaved(t, f); strings.Contains(s, "token_enc") {
		t.Fatalf("token left in the file: %s", s)
	}
	if a.mcp.token != "" {
		t.Fatal("token left in memory")
	}
	if st := a.McpAutoStart(); st.Running {
		t.Fatal("auto start after disable")
	}
	st2, tok2 := enabled(t, a, f)
	if tok2 == tok {
		t.Fatal("same token after disable")
	}
	if code := ping(st2.Port, tok); code != 401 {
		t.Fatalf("old token → %d", code)
	}
	// After a relaunch the disabled state holds too.
	a.McpDisable()
	b := relaunch(t, f)
	if st := b.McpAutoStart(); st.Running {
		t.Fatal("auto start after disable + relaunch")
	}
}

func TestAutoStartRules(t *testing.T) {
	a, f := newMcpTestApp(t)
	// Off by default, and off without StartAtLaunch.
	if st := a.McpAutoStart(); st.Running {
		t.Fatal("started while off")
	}
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, StartAtLaunch: true, IdleMinutes: 30})
	if st := a.McpAutoStart(); st.Running {
		t.Fatal("started with StartAtLaunch but no token yet")
	}
	_, tok := enabled(t, a, f)
	// Lock and window close stop; AutoStart brings the same token back.
	for _, stop := range []func(){func() { a.McpLocked() }, func() { a.mcp.stop("window-closed") }} {
		stop()
		if a.McpStatus().Running {
			t.Fatal("still running after stop")
		}
		if a.mcp.windowClosed {
			// The old page cannot restart MCP: only a new window can.
			if st := a.McpAutoStart(); st.Running {
				t.Fatal("auto start with the window gone")
			}
			a.mcp.windowOpened()
		}
		st := a.McpAutoStart()
		if !st.Running || ping(st.Port, tok) != 200 {
			t.Fatalf("auto start: %+v", st)
		}
	}
	// Relaunch: starts with the saved token, no dialog.
	a.mcp.stop("quit")
	before := f.dialogCount()
	b := relaunch(t, f)
	st := b.McpAutoStart()
	if !st.Running || ping(st.Port, tok) != 200 || f.dialogCount() != before {
		t.Fatalf("relaunch auto start: %+v", st)
	}
	// Idle and quit are not auto-start reasons within a process.
	b.mcp.stop("idle")
	if st := b.McpAutoStart(); st.Running {
		t.Fatal("auto start after idle")
	}
	// Keychain unavailable at launch: no start, and the saved token is kept for later.
	c := relaunch(t, f)
	c.mcp.d.decrypt = func(string) (string, error) { return "", errors.New("locked") }
	if st := c.McpAutoStart(); st.Running {
		t.Fatal("started without decrypting")
	}
	if !strings.Contains(readSaved(t, f), "token_enc") {
		t.Fatal("saved token dropped on a keychain error")
	}
}

func TestTamperedConfigDropsSavedToken(t *testing.T) {
	a, f := newMcpTestApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, StartAtLaunch: true, IdleMinutes: 30})
	enabled(t, a, f)
	a.mcp.stop("quit")
	var s mcp.Saved
	_ = json.Unmarshal([]byte(readSaved(t, f)), &s)
	s.Config.StoreIDs = append(s.Config.StoreIDs, "s2")
	s.Config.AllowWrites = true
	if err := mcp.SaveSaved(f.path, s); err != nil {
		t.Fatal(err)
	}
	b := relaunch(t, f)
	if st := b.McpAutoStart(); st.Running {
		t.Fatal("edited mcp.json started MCP with wider access")
	}
	if strings.Contains(readSaved(t, f), "token_enc") {
		t.Fatal("mismatched token kept")
	}
	// An explicit enable shows the access in the dialog.
	f.allow(true)
	f.advance(time.Minute)
	if _, err := b.McpEnable("en"); err != nil {
		t.Fatal(err)
	}
	if d := f.lastDialog(); !strings.Contains(d.Message, "Allowed stores: 2") || !strings.Contains(d.Message, "Changes to orders") {
		t.Fatalf("enable dialog hides the access: %q", d.Message)
	}
}

func TestLockStopsServer(t *testing.T) {
	a, f := newMcpTestApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, AllowWrites: true, ShowPersonalData: true, IdleMinutes: 30})
	st, tok := enabled(t, a, f)
	if cfg := a.mcp.toolConfig(); len(cfg.StoreIDs) != 1 || !cfg.AllowWrites {
		t.Fatalf("running: %+v", cfg)
	}
	if s := a.McpLocked(); s.Running || s.StopReason != "locked" {
		t.Fatalf("%+v", s)
	}
	if code := ping(st.Port, tok); code == 200 { // the port may already be reused by another test
		t.Fatalf("still serving after lock: %d", code)
	}
	if tok2, err := a.McpToken("en"); tok2 != "" || err != nil {
		t.Fatalf("token while stopped: %q %v", tok2, err)
	}
	// While stopped the tools see no store and no writes.
	if cfg := a.mcp.toolConfig(); len(cfg.StoreIDs) != 0 || cfg.AllowWrites || cfg.ShowPersonalData {
		t.Fatalf("%+v", cfg)
	}
}

func TestAuthFailuresRevokeTokenAndFixedPort(t *testing.T) {
	a, f := newMcpTestApp(t)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	fixed := l.Addr().(*net.TCPAddr).Port
	l.Close()
	configure(t, a, f, mcp.Config{StartAtLaunch: true, Port: fixed, IdleMinutes: 30})
	st, tok := enabled(t, a, f)
	if st.Port != fixed || !a.McpStatus().FixedPort {
		t.Fatalf("%+v", st)
	}
	// 20 bad tokens; every 5 the lockout starts, so the server's (fake) clock moves past it.
	bad := strings.Repeat("x", 43)
	for i := range 20 {
		if i > 0 && i%5 == 0 {
			f.advance(61 * time.Second)
		}
		if code := ping(fixed, bad); code != 401 {
			t.Fatalf("bad token %d → %d", i+1, code)
		}
	}
	got := a.McpStatus()
	if got.Running || got.StopReason != "auth-failures" || got.Config.Port != 0 || got.FixedPort {
		t.Fatalf("after auth failures: %+v", got)
	}
	f.mu.Lock()
	notes := len(f.notes)
	f.mu.Unlock()
	if notes != 1 {
		t.Fatalf("notifications %d", notes)
	}
	if s := readSaved(t, f); strings.Contains(s, "token_enc") || strings.Contains(s, `"port": `+strconv.Itoa(fixed)) {
		t.Fatalf("token or fixed port kept: %s", s)
	}
	// No silent restart, in this process or after a relaunch.
	if st := a.McpAutoStart(); st.Running {
		t.Fatal("auto start after auth failures")
	}
	if st := relaunch(t, f).McpAutoStart(); st.Running {
		t.Fatal("auto start after auth failures + relaunch")
	}
	// An explicit enable: new token, random port.
	st2, tok2 := enabled(t, a, f)
	if tok2 == tok || st2.Port == fixed || st2.Config.Port != 0 {
		t.Fatalf("reused: port %d", st2.Port)
	}
	if ping(st2.Port, tok) != 401 || ping(st2.Port, tok2) != 200 {
		t.Fatal("token check")
	}
	if strings.Contains(f.visible(), tok) || strings.Contains(f.visible(), tok2) {
		t.Fatal("token leaked")
	}
}

func TestTokenAndRotateNeedConfirmation(t *testing.T) {
	a, f := newMcpTestApp(t)
	st, tok := enabled(t, a, f)
	f.allow(false)
	if got, err := a.McpToken("en"); got != "" || err == nil {
		t.Fatalf("token without a yes: %q", got)
	}
	f.advance(time.Minute)
	if _, err := a.McpRotate("en"); err == nil {
		t.Fatal("rotated without a yes")
	}
	if ping(st.Port, tok) != 200 {
		t.Fatal("refused rotate changed the token")
	}
	f.advance(time.Minute)
	f.allow(true)
	st2, err := a.McpRotate("en")
	if err != nil || !st2.Running || st2.Port != st.Port {
		t.Fatalf("%+v %v", st2, err)
	}
	if ping(st.Port, tok) != 401 {
		t.Fatal("old token works after rotate")
	}
	f.advance(time.Minute)
	tok2, err := a.McpToken("en")
	if err != nil || tok2 == tok || ping(st.Port, tok2) != 200 {
		t.Fatalf("new token %v", err)
	}
	if d := f.lastDialog(); d.Allow != "Show" || d.Cancel != "Cancel" {
		t.Fatalf("%+v", d)
	}
}

func TestStatusEventHasNoToken(t *testing.T) {
	a, f := newMcpTestApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, StartAtLaunch: true, IdleMinutes: 30})
	st, tok := enabled(t, a, f)
	f.allow(true)
	a.McpRotate("en")
	f.advance(time.Minute)
	tok2, _ := a.McpToken("en")
	a.McpLocked()
	a.McpAutoStart()
	a.McpDisable()
	raw, _ := json.Marshal(a.McpStatus())
	vis := f.visible() + string(raw)
	for _, secret := range []string{tok, tok2} {
		if secret == "" || strings.Contains(vis, secret) {
			t.Fatalf("token visible in events/notifications/dialogs/logs/status")
		}
	}
	var statuses int
	for _, e := range f.events {
		if strings.HasPrefix(e, "mcp:status ") {
			statuses++
			if strings.Contains(strings.ToLower(e), `"token`) {
				t.Fatalf("status event has a token field: %s", e)
			}
		}
	}
	if statuses == 0 {
		t.Fatal("no status events")
	}
	if !strings.Contains(string(raw), `"running":false`) || st.URL == "" || !strings.HasSuffix(st.URL, "/mcp") {
		t.Fatalf("%s %q", raw, st.URL)
	}
}

func TestRespondValidatesArguments(t *testing.T) {
	a, f := newMcpTestApp(t)
	f.stores = "" // this test answers itself
	type res struct {
		raw json.RawMessage
		err error
	}
	out := make(chan res, 1)
	go func() {
		raw, err := a.mcp.relay.Call(context.Background(), mcp.RelayRequest{Op: mcp.OpStores, Args: map[string]any{}})
		out <- res{raw, err}
	}()
	var id string
	deadline := time.Now().Add(2 * time.Second)
	for id == "" && time.Now().Before(deadline) {
		f.mu.Lock()
		for _, e := range f.events {
			if rest, ok := strings.CutPrefix(e, "mcp:call "); ok {
				var req mcp.RelayRequest
				_ = json.Unmarshal([]byte(rest), &req)
				id = req.ID
			}
		}
		f.mu.Unlock()
		time.Sleep(time.Millisecond)
	}
	if len(id) != 32 {
		t.Fatalf("no call event: %q", id)
	}
	for _, bad := range []string{"", "1", id[:31], id + "0", "../" + id[3:]} {
		if a.McpRespond(bad, true, `[]`, "") {
			t.Errorf("id %q accepted", bad)
		}
	}
	if a.McpRespond(id, true, `[{"id":"s1","name":"A"}]`, "") != true {
		t.Fatal("good answer refused")
	}
	if a.McpRespond(id, true, `[]`, "") {
		t.Fatal("second answer accepted")
	}
	if r := <-out; r.err != nil || string(r.raw) != `[{"id":"s1","name":"A"}]` {
		t.Fatalf("%s %v", r.raw, r.err)
	}
	// Without MCP wired up nothing is accepted.
	if (&App{}).McpRespond(id, true, `[]`, "") {
		t.Fatal("nil control accepted")
	}
}

func TestBadLangFallsBackToEnglish(t *testing.T) {
	a, f := newMcpTestApp(t)
	f.allow(false)
	for _, lang := range []string{"", "fr", "BG", "bg\n", "<script>"} {
		f.advance(time.Minute)
		a.McpEnable(lang)
		if d := f.lastDialog(); d.Cancel != "Cancel" || d.Title != mcpText["en"]["enableTitle"] {
			t.Errorf("%q: %+v", lang, d)
		}
	}
	f.advance(time.Minute)
	a.McpEnable("bg")
	if d := f.lastDialog(); d.Cancel != "Откажи" || d.Allow != "Включи" {
		t.Fatalf("bg: %+v", d)
	}
}

func TestWriteDialogIsNative(t *testing.T) {
	a, f := newMcpTestApp(t)
	c := mcp.Change{Tool: "update_order_status", StoreName: "Shop", Target: "Order #12", Lines: []string{"Status: processing → completed"}}
	conf := mcpConfirmer{a.mcp}
	f.allow(false)
	if conf.Confirm(context.Background(), c) {
		t.Fatal("refusal approved")
	}
	f.advance(mcpCooldown)
	f.allow(true)
	if !conf.Confirm(context.Background(), c) {
		t.Fatal("approval refused")
	}
	d := f.lastDialog()
	for _, want := range []string{"Shop", "Order #12", "processing → completed", "email"} {
		if !strings.Contains(d.Message, want) {
			t.Errorf("dialog lacks %q: %q", want, d.Message)
		}
	}
	if d.Cancel != "Cancel" || d.Allow != "Allow this change" || !strings.Contains(d.Message, "Request code: ") {
		t.Fatalf("%+v", d)
	}
	// A cancelled request closes the wait even if the dialog stays open.
	f.setAnswer(func(mcpDialog) (bool, bool) { return false, false })
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	if conf.Confirm(ctx, c) {
		t.Fatal("approved without an answer")
	}
}

// Settings and token live only in Go: the page's backup and settings store never mention MCP.
func TestBackupAndSettingsStoreNeverHoldMcp(t *testing.T) {
	for _, p := range []string{"src/utils/backup.ts", "src/stores/appSettingsStore.ts"} {
		raw, err := os.ReadFile(root + p)
		if err != nil {
			t.Fatal(err)
		}
		if strings.Contains(strings.ToLower(string(raw)), "mcp") {
			t.Errorf("%s mentions MCP: its settings and token must stay in Go (mcp.json)", p)
		}
	}
	// mcp.json is not in the report or backup folders' settings files.
	if p := mcpConfigPath(); filepath.Base(p) != "mcp.json" || p == reportFolder().ConfigFile || p == backupFolder().ConfigFile {
		t.Fatalf("%q", p)
	}
}

func TestNilControlIsSafe(t *testing.T) {
	a := &App{}
	if st := a.McpStatus(); st.Running {
		t.Fatal()
	}
	if _, err := a.McpEnable("en"); err == nil {
		t.Fatal("enable without control")
	}
	if tok, err := a.McpToken("en"); tok != "" || err == nil {
		t.Fatal()
	}
	a.McpDisable()
	a.McpLocked()
	a.McpAutoStart()
}

func TestLockDuringEnableDialogVoidsIt(t *testing.T) {
	for _, reason := range []string{"locked", "window-closed"} {
		a, _ := newMcpTestApp(t)
		open := make(chan func(bool), 1)
		a.mcp.d.ask = func(d mcpDialog, answer func(bool)) { open <- answer }
		done := make(chan error, 1)
		go func() { _, err := a.McpEnable("en"); done <- err }()
		answer := <-open
		a.mcp.stop(reason) // not running: still voids the open dialog
		answer(true)
		if err := <-done; !errors.Is(err, errMcpChanged) {
			t.Fatalf("%s: %v", reason, err)
		}
		if a.McpStatus().Running {
			t.Fatalf("%s: started", reason)
		}
		// While blocked, enable does not even ask.
		a.mcp.d.ask = func(d mcpDialog, answer func(bool)) { answer(true) }
		if _, err := a.McpEnable("en"); !errors.Is(err, errMcpLocked) || a.McpStatus().Running {
			t.Fatalf("%s: enable while blocked: %v", reason, err)
		}
	}
}

func TestConfigureDialogPutsSecurityFirstAndQuotesIds(t *testing.T) {
	old := mcp.Config{StoreIDs: []string{"s1"}, IdleMinutes: 30}
	next := mcp.Config{StoreIDs: []string{"s1", "store-2", "x\nChanges: off", "evil\u202e", strings.Repeat("a", 200)},
		AllowWrites: true, ShowPersonalData: true, Port: 4321, IdleMinutes: 30}
	refs := []mcp.StoreRef{{ID: "store-2", Name: "Two\u202e\nChanges: off", URL: "https://Store-2.example/shop"}}
	d := configureDialog("en", old, next, refs)
	lines := strings.Split(d.Message, "\n")
	if strings.Contains(d.Message, "\nChanges: off") || strings.Contains(d.Message, "\u202e") || strings.Contains(d.Message, strings.Repeat("a", 129)) {
		t.Fatalf("hostile ids reached the dialog: %q", d.Message)
	}
	var order []string
	for _, l := range lines {
		switch {
		case strings.HasPrefix(l, "Customer personal data"), strings.HasPrefix(l, "Changes to orders"), strings.HasPrefix(l, "Fixed port"):
			order = append(order, "security")
		case strings.HasPrefix(l, "New stores"):
			order = append(order, "stores")
			if !strings.Contains(l, "“Two Changes: off” (https://store-2.example/shop)") {
				t.Fatalf("store not named or id not quoted: %q", l)
			}
		}
	}
	if strings.Join(order, ",") != "security,security,security,stores" {
		t.Fatalf("order %v in %q", order, d.Message)
	}
	if q := quoteOne("a\n\nb\u202e"+strings.Repeat("c", 100), 10); strings.ContainsAny(q, "\n\u202e") || len([]rune(q)) != 13 {
		t.Fatalf("%q", q)
	}
}

func TestSaveFailureFailsClosed(t *testing.T) {
	a, f := newMcpTestApp(t)
	configure(t, a, f, mcp.Config{StartAtLaunch: true, IdleMinutes: 30})
	st, tok := enabled(t, a, f)
	saveErr, removeErr := errors.New("disk full"), errors.New("permission denied")
	var failSave, failRemove bool
	var mu sync.Mutex
	a.mcp.d.save = func(p string, s mcp.Saved) error {
		mu.Lock()
		defer mu.Unlock()
		if failSave {
			return saveErr
		}
		return mcp.SaveSaved(p, s)
	}
	a.mcp.d.remove = func(p string) error {
		mu.Lock()
		defer mu.Unlock()
		if failRemove {
			return removeErr
		}
		return os.Remove(p)
	}
	mu.Lock()
	failSave, failRemove = true, true
	mu.Unlock()
	got := a.McpDisable()
	if got.Running || !got.SaveFailed || ping(st.Port, tok) == 200 || a.mcp.token != "" {
		t.Fatalf("%+v", got)
	}
	f.mu.Lock()
	notes := strings.Join(f.notes, "|")
	f.mu.Unlock()
	if !strings.Contains(notes, "not saved") {
		t.Fatalf("not notified: %q", notes)
	}
	// The old file still holds the token, but nothing in this process will use it.
	if st := a.McpAutoStart(); st.Running {
		t.Fatal("auto start after a failed revoke")
	}
	// Remove works again: the next change retries and removes the stale file (fail closed).
	mu.Lock()
	failRemove = false
	mu.Unlock()
	if st := a.McpAutoStart(); st.SaveFailed {
		t.Fatal("not retried")
	}
	if _, err := os.Stat(f.path); !os.IsNotExist(err) {
		t.Fatal("stale mcp.json with the token kept")
	}
	// Save fails, remove works: one change removes the file and reports the error.
	mu.Lock()
	failSave = true
	mu.Unlock()
	f.advance(time.Minute)
	if _, err := a.McpConfigure(mcp.Config{IdleMinutes: 10}, "en"); !errors.Is(err, errMcpSave) || a.McpStatus().SaveFailed {
		t.Fatalf("%v", err)
	}
	// Quit retries too.
	mu.Lock()
	failRemove = true
	mu.Unlock()
	_ = os.WriteFile(f.path, []byte(`{"config":{"start_at_launch":true},"token_enc":"enc:00"}`), 0o600)
	a.McpDisable()
	mu.Lock()
	failSave, failRemove = false, false
	mu.Unlock()
	a.mcp.stop("quit")
	if strings.Contains(readSaved(t, f), "token_enc") || a.McpStatus().SaveFailed {
		t.Fatal("quit did not retry")
	}
}

func TestLockAndWindowFlagsAreSeparate(t *testing.T) {
	a, f := newMcpTestApp(t)
	f.allow(true)
	// locked → window closed → window opened: still locked, enable refused without a dialog.
	a.McpLocked()
	a.mcp.stop("window-closed")
	a.mcp.windowOpened()
	before := f.dialogCount()
	if _, err := a.McpEnable("en"); !errors.Is(err, errMcpLocked) || f.dialogCount() != before {
		t.Fatalf("enable while locked: %v", err)
	}
	// The real unlock clears the lock: enable works.
	a.McpAutoStart()
	if st, err := a.McpEnable("en"); err != nil || !st.Running {
		t.Fatalf("%+v %v", st, err)
	}

	// StartAtLaunch: window closed → locked → unlock alone does not start.
	b, g := newMcpTestApp(t)
	configure(t, b, g, mcp.Config{StartAtLaunch: true, IdleMinutes: 30})
	enabled(t, b, g)
	b.mcp.stop("window-closed")
	b.McpLocked()
	if st := b.McpAutoStart(); st.Running {
		t.Fatal("auto start with the window closed")
	}
	// Unlock + window open: starts.
	b.mcp.windowOpened()
	if st := b.McpAutoStart(); !st.Running {
		t.Fatal("no auto start after unlock and window open")
	}
}

func TestServerStopEndsSessionToken(t *testing.T) {
	a, f := newMcpTestApp(t)
	enabled(t, a, f)
	a.mcp.server.Stop("idle") // the server's own stop, not one of ours
	if a.mcp.token != "" {
		t.Fatal("session token kept after an idle stop")
	}
	if st := a.McpStatus(); st.Running || st.StopReason != "idle" {
		t.Fatalf("%+v", st)
	}
}

// One gate for every native dialog: a write cannot stack on a settings dialog, a timed-out
// dialog keeps the gate until it is clicked (the click changes nothing), the user is told the
// request expired, and every dialog carries its own request code.
func TestOneDialogGateForSettingsAndWrites(t *testing.T) {
	a, f := newMcpTestApp(t)
	a.mcp.dialogTimeout = 20 * time.Millisecond
	open := make(chan func(bool), 1)
	var shown []mcpDialog
	var mu sync.Mutex
	a.mcp.d.ask = func(d mcpDialog, answer func(bool)) {
		mu.Lock()
		shown = append(shown, d)
		mu.Unlock()
		open <- answer
	}
	if _, err := a.McpEnable("en"); !errors.Is(err, errMcpDeclined) {
		t.Fatalf("timed out enable: %v", err)
	}
	late := <-open
	f.advance(mcpCooldown + time.Second)
	// The expired dialog is still on screen: no second dialog of any kind.
	write := mcp.Change{Tool: "update_stock", StoreName: "Shop", Target: "Product #1"}
	if (mcpConfirmer{a.mcp}).Confirm(context.Background(), write) {
		t.Fatal("write approved while another dialog is open")
	}
	if _, err := a.McpEnable("en"); !errors.Is(err, errMcpBusy) {
		t.Fatalf("stacked: %v", err)
	}
	mu.Lock()
	n := len(shown)
	first := shown[0]
	mu.Unlock()
	if n != 1 {
		t.Fatalf("dialogs shown %d", n)
	}
	_, code, _ := strings.Cut(first.Message, "Request code: ")
	if len(code) != 6 || !strings.Contains(f.visible(), "Request "+code+" was not answered in time. Nothing was changed.") {
		t.Fatalf("code %q, notes %q", code, f.visible())
	}
	late(true) // inert, frees the gate
	if a.McpStatus().Running {
		t.Fatal("late click enabled MCP")
	}
	a.mcp.dialogTimeout = 2 * time.Second
	go func() { (<-open)(true) }()
	if st, err := a.McpEnable("en"); err != nil || !st.Running {
		t.Fatalf("after the late click: %+v %v", st, err)
	}
	mu.Lock()
	second := shown[1]
	mu.Unlock()
	if strings.Contains(second.Message, code) {
		t.Fatal("request code reused")
	}
	// An explicit Cancel is not an expiry: no notice.
	notes := len(f.notes)
	f.advance(time.Minute)
	go func() { (<-open)(false) }()
	if (mcpConfirmer{a.mcp}).Confirm(context.Background(), write) {
		t.Fatal("refusal approved")
	}
	if len(f.notes) != notes {
		t.Fatalf("notice after Cancel: %v", f.notes)
	}
}

// A change between the confirmation (or the decision that none is needed) and applying it
// voids the configure, narrowing included.
func TestConfigureRechecksAfterConfirm(t *testing.T) {
	a, f := newMcpTestApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1", "s2"}, IdleMinutes: 30})
	for name, next := range map[string]mcp.Config{
		"narrowing": {StoreIDs: []string{"s1"}, IdleMinutes: 30},
		"widening":  {StoreIDs: []string{"s1", "s2", "s3"}, IdleMinutes: 30},
	} {
		f.allow(true)
		a.mcp.afterConfirm = func() { a.mcp.disable() }
		if _, err := a.McpConfigure(next, "en"); !errors.Is(err, errMcpChanged) {
			t.Fatalf("%s: %v", name, err)
		}
		if got := a.McpStatus().Config.StoreIDs; len(got) != 2 {
			t.Fatalf("%s applied: %v", name, got)
		}
		f.advance(time.Minute)
	}
}

// Where the native dialog could make Allow the default, nothing is shown and the user is told.
func TestUnsafeDialogRefuses(t *testing.T) {
	a, f := newMcpTestApp(t)
	f.allow(true)
	a.mcp.d.dialogSafe = func() bool { return false }
	if st, err := a.McpEnable("en"); !errors.Is(err, errMcpDeclined) || st.Running {
		t.Fatalf("%+v %v", st, err)
	}
	if (mcpConfirmer{a.mcp}).Confirm(context.Background(), mcp.Change{Tool: "update_stock"}) {
		t.Fatal("write approved")
	}
	if f.dialogCount() != 0 || !strings.Contains(f.visible(), "cannot show StoreOS's confirmation dialog safely") {
		t.Fatalf("dialogs %d, %q", f.dialogCount(), f.visible())
	}
}

// At Debug, Wails logs bound calls with arguments and results (the token, store data).
func TestWailsLogLevelIsNotDebug(t *testing.T) {
	o := appOptions("x", &App{}, fstest.MapFS{})
	if o.LogLevel < slog.LevelInfo || o.Logger != nil {
		t.Fatalf("log level %v, custom logger %v", o.LogLevel, o.Logger != nil)
	}
}

// Disable while mcp.json can be neither written nor removed: the next launch must not start
// with the old saved token. The keychain keeps a revocation mark for that ciphertext.
func TestFailedRevokeSurvivesRelaunch(t *testing.T) {
	a, f := newMcpTestApp(t)
	configure(t, a, f, mcp.Config{StartAtLaunch: true, IdleMinutes: 30})
	enabled(t, a, f)
	if !strings.Contains(readSaved(t, f), "token_enc") {
		t.Fatal("no saved token to revoke")
	}
	a.mcp.d.save = func(string, mcp.Saved) error { return errors.New("disk full") }
	a.mcp.d.remove = func(string) error { return errors.New("permission denied") }
	if !a.McpDisable().SaveFailed {
		t.Fatal("save did not fail")
	}
	a.mcp.server.Stop("quit")
	// Relaunch: the stale file is still there, with the token.
	b := relaunch(t, f)
	if st := b.McpAutoStart(); st.Running {
		t.Fatal("auto start with a revoked token")
	}
	// A keychain that cannot answer is not a yes either.
	f.mu.Lock()
	f.marksErr = errors.New("keychain locked")
	f.mu.Unlock()
	c := relaunch(t, f)
	if st := c.McpAutoStart(); st.Running {
		t.Fatal("auto start while the revocation mark cannot be read")
	}
	// A normal launch with a fresh saved token still starts.
	f.mu.Lock()
	f.marksErr = nil
	f.mu.Unlock()
	d := relaunch(t, f)
	f.advance(time.Minute)
	configure(t, d, f, mcp.Config{StartAtLaunch: true, IdleMinutes: 30})
	enabled(t, d, f)
	d.mcp.server.Stop("quit")
	if st := relaunch(t, f).McpAutoStart(); !st.Running {
		t.Fatal("a valid saved token did not start")
	}
}

// The dialog gate is freed on every path where no dialog stays on screen: a request that was
// already cancelled, a dialog callback that panics, and a timed-out dialog once it is clicked.
func TestDialogGateIsAlwaysReleased(t *testing.T) {
	a, f := newMcpTestApp(t)
	write := mcp.Change{Tool: "update_stock", StoreName: "Shop", Target: "Product #1"}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if (mcpConfirmer{a.mcp}).Confirm(ctx, write) {
		t.Fatal("cancelled request approved")
	}
	if f.dialogCount() != 0 || strings.Contains(f.visible(), "expired") {
		t.Fatal("dialog or expiry notice for a cancelled request")
	}
	f.advance(time.Minute)
	f.allow(true)
	if st, err := a.McpEnable("en"); err != nil || !st.Running {
		t.Fatalf("gate stuck after a cancelled request: %+v %v", st, err)
	}
	a.McpDisable()

	f.advance(time.Minute)
	a.mcp.d.ask = func(mcpDialog, func(bool)) { panic("dialog failed") }
	if _, err := a.McpEnable("en"); !errors.Is(err, errMcpDeclined) {
		t.Fatalf("panicking dialog: %v", err)
	}
	f.advance(time.Minute)
	a.mcp.d.ask = f.deps().ask
	if st, err := a.McpEnable("en"); err != nil || !st.Running {
		t.Fatalf("gate stuck after a panic: %+v %v", st, err)
	}
	a.McpDisable()

	f.advance(time.Minute)
	a.mcp.dialogTimeout = 0 // WaitDecision returns at once without showing
	if _, err := a.McpEnable("en"); !errors.Is(err, errMcpDeclined) {
		t.Fatalf("zero timeout: %v", err)
	}
	a.mcp.dialogTimeout = 2 * time.Second
	f.advance(time.Minute)
	if st, err := a.McpEnable("en"); err != nil || !st.Running {
		t.Fatalf("gate stuck after a zero timeout: %+v %v", st, err)
	}
}

// Configure binds every allowed store to the URL the renderer lists; the page's own grants and
// unknown ids are dropped, the dialog names the store and its host, and the same id at a new
// URL asks again.
func TestConfigureBindsStoresToURL(t *testing.T) {
	a, f := newMcpTestApp(t)
	f.allow(true)
	forged := map[string]string{"s1": mcp.StoreGrant("https://evil.example")}
	st, err := a.McpConfigure(mcp.Config{StoreIDs: []string{"s1", "nope"}, Grants: forged, IdleMinutes: 30}, "en")
	if err != nil {
		t.Fatal(err)
	}
	if got := st.Config; len(got.StoreIDs) != 1 || got.Grants["s1"] != mcp.StoreGrant("https://s1.example") {
		t.Fatalf("%+v", got)
	}
	if m := f.lastDialog().Message; !strings.Contains(m, "New stores: “Shop One” (https://s1.example)") {
		t.Fatalf("dialog: %q", m)
	}
	if !strings.Contains(readSaved(t, f), mcp.StoreGrant("https://s1.example")) {
		t.Fatal("grant not saved")
	}
	// Same settings again: nothing new, no dialog.
	f.advance(time.Minute)
	n := f.dialogCount()
	if _, err := a.McpConfigure(mcp.Config{StoreIDs: []string{"s1"}, IdleMinutes: 30}, "en"); err != nil || f.dialogCount() != n {
		t.Fatalf("re-saving asked: %v", err)
	}
	// The store moved: saving again is a widening and names the new host.
	f.mu.Lock()
	f.stores = `[{"id":"s1","name":"Shop One","url":"https://other.example"}]`
	f.mu.Unlock()
	f.allow(false)
	if _, err := a.McpConfigure(mcp.Config{StoreIDs: []string{"s1"}, IdleMinutes: 30}, "en"); !errors.Is(err, errMcpDeclined) {
		t.Fatalf("moved store applied without a yes: %v", err)
	}
	if m := f.lastDialog().Message; !strings.Contains(m, "(https://other.example)") {
		t.Fatalf("dialog: %q", m)
	}
	// A store list that cannot be read: nothing changes.
	f.advance(time.Minute)
	f.mu.Lock()
	f.stores = `{}`
	f.mu.Unlock()
	if _, err := a.McpConfigure(mcp.Config{StoreIDs: []string{"s1", "s2"}, IdleMinutes: 30}, "en"); !errors.Is(err, errMcpStores) {
		t.Fatalf("%v", err)
	}
}

// Stores with unusable URLs, or listed twice, are never granted; a long host is shown in full.
func TestGrantRefusesHostileStoreURLs(t *testing.T) {
	long := strings.Repeat("a", 60) + "." + strings.Repeat("b", 60) + "." + strings.Repeat("c", 60) + ".example.com"
	refs := []mcp.StoreRef{
		{ID: "u1", URL: "https://good.com@evil.com"},
		{ID: "u2", URL: "https://good.com\\@evil.com"},
		{ID: "u3", URL: "https://гоод.com"},
		{ID: "u4", URL: "https://good.com/?redirect=evil"},
		{ID: "u5", URL: "javascript:alert(1)"},
		{ID: "d1", URL: "https://a.example"}, {ID: "d1", URL: "https://b.example"},
		{ID: "ok", Name: "Long", URL: "https://" + long + "/" + strings.Repeat("p", 100)},
	}
	got := grantStores(mcp.Config{StoreIDs: []string{"u1", "u2", "u3", "u4", "u5", "d1", "ok"}}, refs)
	if len(got.StoreIDs) != 1 || got.StoreIDs[0] != "ok" || len(got.Grants) != 1 {
		t.Fatalf("%+v", got)
	}
	d := configureDialog("en", mcp.Config{}, got, refs)
	if !strings.Contains(d.Message, "(https://"+long+"/ppp") {
		t.Fatalf("host not shown in full: %q", d.Message)
	}
}

package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/Open-WP-Club/StoreOS/internal/mcp"
	"github.com/Open-WP-Club/StoreOS/internal/secure"
	"github.com/wailsapp/wails/v3/pkg/application"
)

// MCP lives here in Go: settings and token never pass through the page's stores, backups or
// exports. The page can only ask; every widening of access and every token reveal is a native
// dialog that the page cannot answer, and nothing is logged.

// McpStatus is what the page sees. It never carries the token.
type McpStatus struct {
	mcp.Status
	Config          mcp.Config `json:"config"`
	URL             string     `json:"url"`
	ExecPath        string     `json:"execPath"`
	WritesSuspended bool       `json:"writesSuspended"`
	// FixedPort: a fixed port is weaker than a random one (another program can take it while
	// StoreOS is off and wait for a client's token). The UI says so.
	FixedPort bool `json:"fixedPort"`
	// SaveFailed: mcp.json could neither be written nor removed, so an old saved token may still
	// be on disk. StoreOS retries on every change and at quit; the user was notified.
	SaveFailed bool `json:"saveFailed"`
}

type mcpDialog struct{ Title, Message, Allow, Cancel string }

// mcpAsk shows a native dialog. It calls answer(true) only when the user picks Allow; any other
// outcome (Cancel, Escape, closed, nothing) is a refusal.
type mcpAsk func(d mcpDialog, answer func(bool))

type mcpDeps struct {
	path     string
	ask      mcpAsk
	emit     func(name string, data any)
	notify   func(title, body string)
	encrypt  func(string) (string, error)
	decrypt  func(string) (string, error)
	newToken func() (string, error)
	now      func() time.Time
	execPath string
	version  string
	// dialogSafe reports whether the native dialog keeps Allow off the default button (nil:
	// yes). Windows without TaskDialog falls back to a Yes/No MessageBox whose default is Yes.
	dialogSafe func() bool
	// revoke and revoked keep revocation marks in the keychain, for a saved token that could
	// not be taken out of mcp.json (nil: no marks).
	revoke  func(name string) error
	revoked func(name string) (bool, error)
	save    func(path string, s mcp.Saved) error // nil: mcp.SaveSaved
	remove  func(path string) error              // nil: os.Remove
}

const (
	mcpDialogTimeout = 2 * time.Minute
	mcpCooldown      = 10 * time.Second // after a refusal no new dialog, so the page cannot nag
)

var (
	errMcpOff      = errors.New("AI access is not available")
	errMcpBusy     = errors.New("another StoreOS confirmation is open or was just declined; wait a moment")
	errMcpDeclined = errors.New("not confirmed")
	errMcpChanged  = errors.New("AI access changed while the confirmation was open; try again")
	errMcpStart    = errors.New("AI access could not start (is the port in use?)")
	errMcpToken    = errors.New("no access token could be made")
	errMcpSave     = errors.New("the AI access settings could not be saved")
	errMcpLocked   = errors.New("StoreOS is locked or its window is closed")
	errMcpStores   = errors.New("the store list could not be read; try again")
)

// autoStartAfter: the stops after which McpAutoStart may start again (StartAtLaunch only).
var autoStartAfter = map[string]bool{"launch": true, "locked": true, "window-closed": true}

type mcpControl struct {
	d             mcpDeps
	server        *mcp.Server
	tools         *mcp.Tools
	relay         *mcp.EventRelay
	dialogTimeout time.Duration
	cooldown      time.Duration
	afterConfirm  func() // tests only: runs between a confirmation and applying it

	op sync.Mutex // serializes changes and server Start/Stop; never held while a dialog is open
	mu sync.Mutex // guards the fields below; never held while calling the server, a dialog or emit

	cfg       mcp.Config
	token     string // plaintext, memory only
	tokenEnc  string // as in mcp.json; only with StartAtLaunch
	diskEnc   string // the token_enc mcp.json holds as far as we know
	lastStop  string // "launch" until this process stops MCP for the first time
	lang      string
	gen       uint64 // bumped by every change; a dialog's approval is void if it moved
	asking    bool   // a native dialog is on screen (even one that timed out)
	denyUntil time.Time
	// No start while locked or windowClosed. McpAutoStart (the renderer's unlock signal) clears
	// only locked; a new window clears only windowClosed.
	locked       bool
	windowClosed bool
	saveFailed   bool
}

func newMcpControl(d mcpDeps) *mcpControl {
	saved := mcp.LoadSaved(d.path)
	if d.save == nil {
		d.save = mcp.SaveSaved
	}
	if d.remove == nil {
		d.remove = os.Remove
	}
	c := &mcpControl{
		d: d, dialogTimeout: mcpDialogTimeout, cooldown: mcpCooldown,
		cfg: saved.Config.Normalize(), lastStop: "launch", lang: "en",
	}
	c.diskEnc = saved.TokenEnc
	if saved.Config.StartAtLaunch {
		c.tokenEnc = saved.TokenEnc
	}
	c.relay = mcp.NewEventRelay(func(r mcp.RelayRequest) { d.emit("mcp:call", r) })
	c.tools = mcp.NewTools(c.relay, mcpConfirmer{c}, c.toolConfig, func(a mcp.Audit) { d.emit("mcp:audit", a) })
	c.server = mcp.NewServer(c.tools, mcp.Options{Version: d.version, Now: d.now, OnStatus: c.onServerStatus})
	return c
}

func mcpLang(lang string) string {
	if lang == "bg" {
		return "bg"
	}
	return "en"
}

func mcpWidens(old, next mcp.Config) bool {
	old, next = old.Normalize(), next.Normalize()
	return mcp.Widens(old, next) || (next.Port != 0 && next.Port != old.Port) ||
		next.IdleMinutes > old.IdleMinutes
}

func idleOf(cfg mcp.Config) time.Duration { return time.Duration(cfg.IdleMinutes) * time.Minute }

// cfgDigest binds a saved token to the settings it was saved with: an edited mcp.json (more
// stores, personal data, writes) makes the saved token unusable instead of widening access.
func cfgDigest(cfg mcp.Config) string {
	raw, _ := json.Marshal(cfg.Normalize())
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:])
}

func (c *mcpControl) config() mcp.Config {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.cfg
}

// toolConfig is what the tools see: nothing at all while the server is not running.
func (c *mcpControl) toolConfig() mcp.Config {
	cfg := c.config()
	if !c.server.Status().Running {
		cfg.StoreIDs, cfg.AllowWrites, cfg.ShowPersonalData = nil, false, false
	}
	return cfg
}

func (c *mcpControl) status() McpStatus {
	st := c.server.Status()
	c.mu.Lock()
	cfg, last, failed := c.cfg, c.lastStop, c.saveFailed
	c.mu.Unlock()
	out := McpStatus{Status: st, Config: cfg, ExecPath: c.d.execPath,
		WritesSuspended: c.tools.WritesSuspended(), FixedPort: cfg.Port != 0, SaveFailed: failed}
	if st.Running {
		out.URL = "http://" + mcp.Host + ":" + strconv.Itoa(st.Port) + "/mcp"
	} else {
		out.StopReason = last
	}
	return out
}

func (c *mcpControl) emitStatus() { c.d.emit("mcp:status", c.status()) }

func (c *mcpControl) onServerStatus(st mcp.Status) {
	if !st.Running && c.noteStop(st.StopReason) {
		c.mu.Lock()
		t := mcpText[c.lang]
		c.mu.Unlock()
		c.d.notify(t["authTitle"], t["authBody"])
	}
	c.emitStatus()
}

// syncStop applies a stop the server made on its own, in case its callback has not run yet,
// and retries a failed save.
func (c *mcpControl) syncStop() {
	c.retrySave()
	if st := c.server.Status(); !st.Running && st.StopReason != "" {
		c.noteStop(st.StopReason)
	}
}

// noteStop records a stop. After "auth-failures" the token is revoked (memory and file) and a
// fixed port is dropped, so the next start needs an explicit enable, a new token and a random
// port: something else may be waiting on the released port for a client's token. It reports
// whether this call revoked. Every start clears lastStop, so each stop is noted once.
func (c *mcpControl) noteStop(reason string) bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	if reason == "" || c.lastStop == reason {
		return false
	}
	c.lastStop = reason
	c.gen++
	if reason == "auth-failures" {
		c.token, c.tokenEnc = "", ""
		c.cfg.Port = 0
		_ = c.saveLocked()
		return true
	}
	if !c.cfg.StartAtLaunch {
		c.token = "" // a session token ends with the session
	}
	return false
}

// saveLocked writes mcp.json. It fails closed: if the write fails the file is removed (no file
// = MCP off, no saved token); if that fails too, saveFailed is set, the user is told once and
// every later change and quit tries again.
func (c *mcpControl) saveLocked() error {
	s := mcp.Saved{Config: c.cfg}
	if c.cfg.StartAtLaunch {
		s.TokenEnc = c.tokenEnc
	}
	if c.d.save(c.d.path, s) == nil {
		c.saveFailed, c.diskEnc = false, s.TokenEnc
		return nil
	}
	if err := c.d.remove(c.d.path); err == nil || errors.Is(err, fs.ErrNotExist) {
		c.saveFailed, c.diskEnc = false, ""
		return errMcpSave
	}
	// The old file stays. Its saved token must not start MCP at a later launch: mark it as
	// revoked in the keychain (if that fails too, see docs/MCP.md, residual risks).
	if c.diskEnc != "" && c.d.revoke != nil && c.d.revoke(mcpRevokedName(c.diskEnc)) == nil {
		if c.tokenEnc == c.diskEnc {
			c.tokenEnc = ""
		}
	}
	if !c.saveFailed {
		t := mcpText[c.lang]
		c.d.notify(t["saveTitle"], t["saveBody"])
	}
	c.saveFailed = true
	return errMcpSave
}

func (c *mcpControl) retrySave() {
	c.mu.Lock()
	if c.saveFailed {
		_ = c.saveLocked()
	}
	c.mu.Unlock()
}

// sealLocked stores tok for StartAtLaunch, bound to the current settings.
// mcpRevokedName is the keychain account of a revocation mark for one saved ciphertext.
func mcpRevokedName(enc string) string {
	sum := sha256.Sum256([]byte(enc))
	return "mcp-revoked-" + hex.EncodeToString(sum[:16])
}

func (c *mcpControl) sealLocked(tok string) {
	c.tokenEnc = ""
	if !c.cfg.StartAtLaunch || tok == "" {
		return
	}
	if enc, err := c.d.encrypt(tok + "\n" + cfgDigest(c.cfg)); err == nil {
		c.tokenEnc = enc
	}
}

// unsealLocked returns the saved token if it decrypts and belongs to cfg. A token saved with
// other settings is dropped.
func (c *mcpControl) unsealLocked(cfg mcp.Config) string {
	if c.tokenEnc == "" || !cfg.StartAtLaunch {
		return ""
	}
	if c.d.revoked != nil {
		gone, err := c.d.revoked(mcpRevokedName(c.tokenEnc))
		if err != nil {
			return "" // keychain unavailable: no start, keep it for a later try
		}
		if gone {
			c.tokenEnc = ""
			return ""
		}
	}
	plain, err := c.d.decrypt(c.tokenEnc)
	if err != nil {
		return "" // keychain unavailable: keep it for a later try
	}
	tok, digest, ok := strings.Cut(plain, "\n")
	if !ok || digest != cfgDigest(cfg) || len(tok) < 32 {
		c.tokenEnc = ""
		_ = c.saveLocked()
		return ""
	}
	return tok
}

// confirm reads the settings and the change counter together, builds the dialog from that
// same snapshot and shows it (build returns false when no dialog is needed). The returned
// counter voids the approval if anything changed before the caller applies it.
func (c *mcpControl) confirm(build func(cfg mcp.Config) (mcpDialog, bool)) (uint64, error) {
	c.mu.Lock()
	cfg, gen := c.cfg, c.gen
	c.mu.Unlock()
	if d, need := build(cfg); need {
		if err := c.ask(context.Background(), c.dialogTimeout, d); err != nil {
			return 0, err
		}
	}
	if c.afterConfirm != nil {
		c.afterConfirm()
	}
	return gen, nil
}

// always is a confirm builder for a dialog that does not depend on the settings.
func always(d mcpDialog) func(mcp.Config) (mcpDialog, bool) {
	return func(mcp.Config) (mcpDialog, bool) { return d, true }
}

// ask is the one gate for every native dialog (settings, token and writes): one at a time,
// a pause after a refusal, and a request code in the text. A dialog that times out stays inert
// and keeps the gate until it is actually answered, so dialogs never stack; the user is told
// the request expired and nothing changed.
func (c *mcpControl) ask(ctx context.Context, timeout time.Duration, d mcpDialog) error {
	c.mu.Lock()
	if c.asking || c.d.now().Before(c.denyUntil) {
		c.mu.Unlock()
		return errMcpBusy
	}
	t := mcpText[c.lang]
	if c.d.dialogSafe != nil && !c.d.dialogSafe() {
		c.denyUntil = c.d.now().Add(c.cooldown)
		c.mu.Unlock()
		c.d.notify(t["unsafeTitle"], t["unsafeBody"])
		return errMcpDeclined
	}
	c.asking = true
	c.mu.Unlock()
	code := mcpRequestCode()
	d.Message += "\n\n" + fmt.Sprintf(t["code"], code)
	var once sync.Once
	release := func() {
		once.Do(func() {
			c.mu.Lock()
			c.asking = false
			c.mu.Unlock()
		})
	}
	var refused atomic.Bool
	// owned: whoever sets it first owns the gate. The dialog callback takes it before showing;
	// if WaitDecision returns first (cancelled, timed out before the callback ran), ask takes
	// it, frees the gate, and a late callback shows nothing.
	var owned atomic.Bool
	ok := mcp.WaitDecision(ctx, timeout, func(answer func(bool)) {
		if !owned.CompareAndSwap(false, true) {
			return
		}
		defer func() {
			if r := recover(); r != nil {
				release()
				panic(r)
			}
		}()
		c.d.ask(d, func(v bool) {
			refused.Store(!v)
			release()
			answer(v)
		})
	})
	noDialog := owned.CompareAndSwap(false, true)
	if noDialog {
		release() // no dialog was shown and none will be
	}
	if ok {
		return nil
	}
	c.mu.Lock()
	c.denyUntil = c.d.now().Add(c.cooldown)
	c.mu.Unlock()
	if !refused.Load() && !noDialog {
		c.d.notify(t["expiredTitle"], fmt.Sprintf(t["expiredBody"], code))
	}
	return errMcpDeclined
}

// mcpRequestCode is a short random code shown in a dialog and in its expiry notice.
func mcpRequestCode() string {
	b := make([]byte, 3)
	_, _ = rand.Read(b)
	return strings.ToUpper(hex.EncodeToString(b))
}

func (c *mcpControl) setLang(lang string) string {
	lang = mcpLang(lang)
	c.mu.Lock()
	c.lang = lang
	c.mu.Unlock()
	return lang
}

func (c *mcpControl) enable(lang string) (McpStatus, error) {
	lang = c.setLang(lang)
	c.syncStop()
	if c.server.Status().Running {
		return c.status(), nil
	}
	if c.isBlocked() {
		return c.status(), errMcpLocked
	}
	gen, err := c.confirm(func(cfg mcp.Config) (mcpDialog, bool) { return enableDialog(lang, cfg), true })
	if err != nil {
		return c.status(), err
	}
	c.op.Lock()
	defer c.op.Unlock()
	c.syncStop()
	c.mu.Lock()
	if c.gen != gen || c.locked || c.windowClosed {
		c.mu.Unlock()
		return c.status(), errMcpChanged
	}
	cfg := c.cfg
	tok := c.token
	if !cfg.StartAtLaunch {
		tok = ""
	} else if tok == "" {
		tok = c.unsealLocked(cfg)
	}
	c.mu.Unlock()
	if tok == "" {
		if tok, err = c.d.newToken(); err != nil {
			return c.status(), errMcpToken
		}
	}
	c.tools.ResumeWrites()
	if _, err := c.server.Start(cfg.Port, tok, idleOf(cfg)); err != nil {
		return c.status(), errMcpStart
	}
	c.mu.Lock()
	c.token, c.lastStop = tok, ""
	c.gen++
	c.sealLocked(tok)
	err = c.saveLocked()
	c.mu.Unlock()
	return c.status(), err
}

func (c *mcpControl) configure(next mcp.Config, lang string) (McpStatus, error) {
	lang = c.setLang(lang)
	next = next.Normalize()
	next.Grants = nil // Go binds stores to URLs; the page's values are ignored
	var refs []mcp.StoreRef
	if len(next.StoreIDs) > 0 {
		var err error
		if refs, err = c.tools.StoreList(context.Background()); err != nil {
			return c.status(), errMcpStores
		}
		next = grantStores(next, refs)
	}
	gen, err := c.confirm(func(cur mcp.Config) (mcpDialog, bool) {
		return configureDialog(lang, cur, next, refs), mcpWidens(cur, next)
	})
	if err != nil {
		return c.status(), err
	}
	c.op.Lock()
	defer c.op.Unlock()
	c.syncStop()
	c.mu.Lock()
	if c.gen != gen {
		c.mu.Unlock()
		return c.status(), errMcpChanged
	}
	tok := c.token
	if tok == "" {
		tok = c.unsealLocked(c.cfg)
	}
	c.cfg = next
	c.gen++
	c.sealLocked(tok)
	err = c.saveLocked()
	c.mu.Unlock()
	c.emitStatus()
	return c.status(), err
}

// grantStores keeps the ids the renderer lists exactly once with a usable URL (mcp.StoreURL)
// and binds each to that URL. Anything else cannot be allowed.
func grantStores(cfg mcp.Config, refs []mcp.StoreRef) mcp.Config {
	ids := []string{}
	cfg.Grants = map[string]string{}
	for _, id := range cfg.StoreIDs {
		var match []mcp.StoreRef
		for _, r := range refs {
			if r.ID == id {
				match = append(match, r)
			}
		}
		if len(match) == 1 && mcp.StoreGrant(match[0].URL) != "" {
			ids = append(ids, id)
			cfg.Grants[id] = mcp.StoreGrant(match[0].URL)
		}
	}
	cfg.StoreIDs = ids
	return cfg.Normalize()
}

// disable is the kill switch: stop and revoke the token in memory and in the file.
func (c *mcpControl) disable() McpStatus {
	c.op.Lock()
	defer c.op.Unlock()
	c.server.Stop("disabled")
	c.mu.Lock()
	c.token, c.tokenEnc, c.lastStop = "", "", "disabled"
	c.gen++
	_ = c.saveLocked()
	c.mu.Unlock()
	c.emitStatus()
	return c.status()
}

func (c *mcpControl) rotate(lang string) (McpStatus, error) {
	lang = c.setLang(lang)
	gen, err := c.confirm(always(mcpTextDialog(lang, "rotate")))
	if err != nil {
		return c.status(), err
	}
	c.op.Lock()
	defer c.op.Unlock()
	c.syncStop()
	c.mu.Lock()
	changed := c.gen != gen
	c.mu.Unlock()
	if changed {
		return c.status(), errMcpChanged
	}
	st := c.server.Status()
	if !st.Running {
		// Nothing to hand out: drop the saved token; the next enable makes a new one.
		c.mu.Lock()
		c.token, c.tokenEnc = "", ""
		c.gen++
		err := c.saveLocked()
		c.mu.Unlock()
		c.emitStatus()
		return c.status(), err
	}
	tok, err := c.d.newToken()
	if err != nil {
		return c.status(), errMcpToken
	}
	c.server.Stop("rotated") // the old token fails from here on
	cfg := c.config()
	if _, err := c.server.Start(st.Port, tok, idleOf(cfg)); err != nil {
		c.mu.Lock()
		c.token, c.tokenEnc = "", ""
		_ = c.saveLocked()
		c.mu.Unlock()
		return c.status(), errMcpStart
	}
	c.mu.Lock()
	c.token, c.lastStop = tok, ""
	c.gen++
	c.sealLocked(tok)
	err = c.saveLocked()
	c.mu.Unlock()
	return c.status(), err
}

// revealToken hands the token to the page only after a native confirmation.
func (c *mcpControl) revealToken(lang string) (string, error) {
	lang = c.setLang(lang)
	if !c.server.Status().Running {
		return "", nil
	}
	gen, err := c.confirm(always(mcpTextDialog(lang, "token")))
	if err != nil {
		return "", err
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.gen != gen || !c.server.Status().Running {
		return "", errMcpChanged
	}
	return c.token, nil
}

// stop is for lock, window close and quit: the server stops, the token stays only with
// StartAtLaunch.
func (c *mcpControl) stop(reason string) McpStatus {
	c.op.Lock()
	defer c.op.Unlock()
	c.server.Stop(reason)
	c.mu.Lock()
	c.gen++ // voids any approval still on screen, running or not
	switch reason {
	case "locked":
		c.locked = true
	case "window-closed":
		c.windowClosed = true
	}
	if !c.cfg.StartAtLaunch {
		c.token = ""
	}
	if c.saveFailed {
		_ = c.saveLocked()
	}
	c.mu.Unlock()
	c.emitStatus()
	return c.status()
}

func (c *mcpControl) isBlocked() bool {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.locked || c.windowClosed
}

// windowOpened ends the window-closed block (the new page calls McpAutoStart).
func (c *mcpControl) windowOpened() {
	c.mu.Lock()
	c.windowClosed = false
	c.mu.Unlock()
}

func (c *mcpControl) autoStart() McpStatus {
	c.op.Lock()
	defer c.op.Unlock()
	c.syncStop()
	if c.server.Status().Running {
		return c.status()
	}
	c.mu.Lock()
	c.locked = false // the renderer calls this once it is unlocked
	if c.windowClosed {
		c.mu.Unlock()
		return c.status()
	}
	cfg := c.cfg
	if !cfg.StartAtLaunch || !autoStartAfter[c.lastStop] {
		c.mu.Unlock()
		return c.status()
	}
	tok := c.token
	if tok == "" {
		tok = c.unsealLocked(cfg)
	}
	c.mu.Unlock()
	if tok == "" {
		return c.status()
	}
	if _, err := c.server.Start(cfg.Port, tok, idleOf(cfg)); err != nil {
		return c.status()
	}
	c.mu.Lock()
	c.token, c.lastStop = tok, ""
	c.gen++
	c.mu.Unlock()
	return c.status()
}

// mcpConfirmer shows the native dialog for one write.
type mcpConfirmer struct{ c *mcpControl }

func (m mcpConfirmer) Confirm(ctx context.Context, ch mcp.Change) bool {
	m.c.mu.Lock()
	lang := m.c.lang
	m.c.mu.Unlock()
	return m.c.ask(ctx, mcp.ConfirmTimeout, writeDialog(lang, ch)) == nil
}

// --- bound methods (callable by the page: they only ask, Go decides) ---

func (a *App) McpStatus() McpStatus {
	if a.mcp == nil {
		return McpStatus{}
	}
	return a.mcp.status()
}

func (a *App) McpEnable(lang string) (McpStatus, error) {
	if a.mcp == nil {
		return McpStatus{}, errMcpOff
	}
	return a.mcp.enable(lang)
}

func (a *App) McpConfigure(cfg mcp.Config, lang string) (McpStatus, error) {
	if a.mcp == nil {
		return McpStatus{}, errMcpOff
	}
	return a.mcp.configure(cfg, lang)
}

func (a *App) McpDisable() McpStatus {
	if a.mcp == nil {
		return McpStatus{}
	}
	return a.mcp.disable()
}

func (a *App) McpRotate(lang string) (McpStatus, error) {
	if a.mcp == nil {
		return McpStatus{}, errMcpOff
	}
	return a.mcp.rotate(lang)
}

// McpToken returns "" while stopped; otherwise the user confirms in a native dialog first.
func (a *App) McpToken(lang string) (string, error) {
	if a.mcp == nil {
		return "", errMcpOff
	}
	return a.mcp.revealToken(lang)
}

func (a *App) McpLocked() McpStatus {
	if a.mcp == nil {
		return McpStatus{}
	}
	return a.mcp.stop("locked")
}

func (a *App) McpAutoStart() McpStatus {
	if a.mcp == nil {
		return McpStatus{}
	}
	return a.mcp.autoStart()
}

func (a *App) McpRespond(id string, ok bool, data string, errMsg string) bool {
	if a.mcp == nil {
		return false
	}
	return a.mcp.relay.Respond(id, ok, data, errMsg)
}

// --- wiring ---

func mcpConfigPath() string {
	base, err := os.UserConfigDir()
	if err != nil {
		return "" // no file: settings do not persist, MCP starts off
	}
	return filepath.Join(base, "com.storeos.desktop", "mcp.json")
}

func startMcp(app *application.App, a *App, version string) {
	exe, _ := os.Executable()
	a.mcp = newMcpControl(mcpDeps{
		path:       mcpConfigPath(),
		ask:        nativeAsk,
		dialogSafe: nativeDialogSafe,
		emit:       func(name string, data any) { app.Event.Emit(name, data) },
		notify:     func(title, body string) { go a.ShowNotification(map[string]any{"title": title, "body": body}) },
		encrypt:    secure.Encrypt,
		decrypt:    secure.Decrypt,
		revoke:     secure.Mark,
		revoked:    secure.Marked,
		newToken:   mcp.NewToken,
		now:        time.Now,
		execPath:   exe,
		version:    version,
	})
}

// nativeDialogSafe is replaced on Windows (nativeask_windows.go).
var nativeDialogSafe = func() bool { return true }

// nativeAsk is app-modal (not a sheet on the page's window). Allow is never the default. On
// macOS Cancel is only the Escape button: Wails gives the default button Return, and a button
// gets one key only, so a default Cancel would not get Escape. Elsewhere Cancel is both.
func nativeAsk(d mcpDialog, answer func(bool)) {
	app := application.Get()
	if app == nil {
		answer(false)
		return
	}
	dlg := app.Dialog.Question().SetTitle(d.Title).SetMessage(d.Message)
	cancel := dlg.AddButton(d.Cancel).OnClick(func() { answer(false) })
	dlg.AddButton(d.Allow).OnClick(func() { answer(true) })
	if runtime.GOOS != "darwin" {
		dlg.SetDefaultButton(cancel)
	}
	dlg.SetCancelButton(cancel)
	dlg.Show()
}

// --- dialog texts ---

var mcpText = map[string]map[string]string{
	"en": {
		"cancel":       "Cancel",
		"enableTitle":  "Turn on AI access (MCP)?",
		"enableBody":   "AI apps on this computer that have the access token will be able to read data from the stores you allowed. Store data can contain text written by others; an AI app may follow it.",
		"enableAllow":  "Turn on",
		"stores":       "Allowed stores: %d",
		"pii":          "Customer personal data: shown",
		"noPii":        "Customer personal data: hidden",
		"writes":       "Changes to orders and stock: allowed, each one needs your approval",
		"noWrites":     "Changes: off",
		"launch":       "Starts with StoreOS: yes (the token is saved, encrypted)",
		"fixedPort":    "Fixed port %d: weaker than a random port, another program could take it while StoreOS is off",
		"widenTitle":   "Give AI apps more access?",
		"widenBody":    "These settings give AI apps more access:",
		"newStores":    "New stores: %s",
		"widenAllow":   "Allow",
		"tokenTitle":   "Show the AI access token?",
		"tokenBody":    "Anyone with this token can use AI access while it is on. Show it only to copy it into your AI app.",
		"tokenAllow":   "Show",
		"rotateTitle":  "Make a new AI access token?",
		"rotateBody":   "The current token stops working at once. AI apps will need the new one.",
		"rotateAllow":  "New token",
		"writeTitle":   "Allow this change?",
		"writeBody":    "An AI app asks to change data in %s:",
		"writeEmail":   "WooCommerce may email the customer about a status change.",
		"writeAllow":   "Allow this change",
		"code":         "Request code: %s",
		"expiredTitle": "AI access request expired",
		"expiredBody":  "Request %s was not answered in time. Nothing was changed.",
		"idle":         "Stops after %d minutes without use",
		"idleLonger":   "Stops after %d minutes without use (was %d)",
		"unsafeTitle":  "AI access request refused",
		"unsafeBody":   "This system cannot show StoreOS's confirmation dialog safely (Windows common controls 6 are missing), so the request was refused.",
		"authTitle":    "AI access stopped",
		"authBody":     "Too many wrong access tokens were tried. Turn AI access on again in Settings: it gets a new token and a random port.",
		"saveTitle":    "AI access settings not saved",
		"saveBody":     "StoreOS could not update or remove its AI access file (mcp.json). A turned-off token may still be on disk; StoreOS keeps trying. Check the permissions of the StoreOS settings folder.",
		"truncatedIDs": "%s and %d more",
	},
	"bg": {
		"cancel":       "Откажи",
		"enableTitle":  "Да се включи ли AI достъпът (MCP)?",
		"enableBody":   "AI приложения на този компютър, които имат токена за достъп, ще могат да четат данни от разрешените магазини. Данните може да съдържат текст, писан от други; AI приложението може да го последва.",
		"enableAllow":  "Включи",
		"stores":       "Разрешени магазини: %d",
		"pii":          "Лични данни на клиенти: показват се",
		"noPii":        "Лични данни на клиенти: скрити",
		"writes":       "Промени в поръчки и наличности: разрешени, всяка с твое одобрение",
		"noWrites":     "Промени: изключени",
		"launch":       "Старт със StoreOS: да (токенът се пази криптиран)",
		"fixedPort":    "Фиксиран порт %d: по-слабо от случаен порт, друга програма може да го заеме, докато StoreOS е спрян",
		"widenTitle":   "Да се даде ли повече достъп на AI приложенията?",
		"widenBody":    "Тези настройки дават повече достъп:",
		"newStores":    "Нови магазини: %s",
		"widenAllow":   "Разреши",
		"tokenTitle":   "Да се покаже ли токенът за AI достъп?",
		"tokenBody":    "Всеки с този токен може да ползва AI достъпа, докато е включен. Покажи го само за да го копираш в AI приложението.",
		"tokenAllow":   "Покажи",
		"rotateTitle":  "Нов токен за AI достъп?",
		"rotateBody":   "Сегашният токен спира да работи веднага. AI приложенията ще имат нужда от новия.",
		"rotateAllow":  "Нов токен",
		"writeTitle":   "Да се разреши ли тази промяна?",
		"writeBody":    "AI приложение иска да промени данни в %s:",
		"writeEmail":   "WooCommerce може да прати имейл на клиента при смяна на статуса.",
		"writeAllow":   "Разреши промяната",
		"code":         "Код на заявката: %s",
		"expiredTitle": "Заявката за AI достъп изтече",
		"expiredBody":  "Заявка %s не получи отговор навреме. Нищо не е променено.",
		"idle":         "Спира след %d минути без използване",
		"idleLonger":   "Спира след %d минути без използване (беше %d)",
		"unsafeTitle":  "Заявката за AI достъп е отказана",
		"unsafeBody":   "Тази система не може да покаже безопасно прозореца за потвърждение на StoreOS (липсват Windows common controls 6), затова заявката е отказана.",
		"authTitle":    "AI достъпът е спрян",
		"authBody":     "Опитани са твърде много грешни токени. Включи AI достъпа отново от Настройки: ще получи нов токен и случаен порт.",
		"saveTitle":    "Настройките за AI достъп не са записани",
		"saveBody":     "StoreOS не успя да обнови или изтрие файла за AI достъп (mcp.json). Изключен токен може още да е на диска; StoreOS ще опитва отново. Провери правата на папката с настройки на StoreOS.",
		"truncatedIDs": "%s и още %d",
	},
}

func mcpTextDialog(lang, key string) mcpDialog {
	t := mcpText[mcpLang(lang)]
	return mcpDialog{Title: t[key+"Title"], Message: t[key+"Body"], Allow: t[key+"Allow"], Cancel: t["cancel"]}
}

func accessLines(t map[string]string, cfg mcp.Config) []string {
	lines := []string{fmt.Sprintf(t["stores"], len(cfg.StoreIDs))}
	if cfg.ShowPersonalData {
		lines = append(lines, t["pii"])
	} else {
		lines = append(lines, t["noPii"])
	}
	if cfg.AllowWrites {
		lines = append(lines, t["writes"])
	} else {
		lines = append(lines, t["noWrites"])
	}
	if cfg.StartAtLaunch {
		lines = append(lines, t["launch"])
	}
	if cfg.Port != 0 {
		lines = append(lines, fmt.Sprintf(t["fixedPort"], cfg.Port))
	}
	lines = append(lines, fmt.Sprintf(t["idle"], cfg.IdleMinutes))
	return lines
}

func enableDialog(lang string, cfg mcp.Config) mcpDialog {
	d := mcpTextDialog(lang, "enable")
	t := mcpText[mcpLang(lang)]
	d.Message += "\n\n" + strings.Join(accessLines(t, cfg.Normalize()), "\n")
	return d
}

// configureDialog shows the security-relevant lines first; page-supplied values (store ids)
// come last, each quoted and shortened on one line.
func configureDialog(lang string, old, next mcp.Config, refs []mcp.StoreRef) mcpDialog {
	d := mcpTextDialog(lang, "widen")
	t := mcpText[mcpLang(lang)]
	old, next = old.Normalize(), next.Normalize()
	var lines []string
	if next.ShowPersonalData && !old.ShowPersonalData {
		lines = append(lines, t["pii"])
	}
	if next.AllowWrites && !old.AllowWrites {
		lines = append(lines, t["writes"])
	}
	if next.StartAtLaunch && !old.StartAtLaunch {
		lines = append(lines, t["launch"])
	}
	if next.Port != 0 && next.Port != old.Port {
		lines = append(lines, fmt.Sprintf(t["fixedPort"], next.Port))
	}
	if next.IdleMinutes > old.IdleMinutes {
		lines = append(lines, fmt.Sprintf(t["idleLonger"], next.IdleMinutes, old.IdleMinutes))
	}
	var added []string
	for _, id := range mcp.NewStores(old, next) {
		added = append(added, storeLabel(id, refs))
	}
	if len(added) > 0 {
		shown := strings.Join(added[:min(len(added), 5)], ", ")
		if len(added) > 5 {
			shown = fmt.Sprintf(t["truncatedIDs"], shown, len(added)-5)
		}
		lines = append(lines, fmt.Sprintf(t["newStores"], shown))
	}
	d.Message += "\n\n" + strings.Join(lines, "\n")
	return d
}

// storeLabel is “name” (scheme://host:port/path) for a store the renderer listed, else the
// quoted id. The host is shown in full (mcp.StoreURL allows ASCII hosts of at most 253
// characters); only a long path is shortened.
func storeLabel(id string, refs []mcp.StoreRef) string {
	for _, r := range refs {
		if r.ID != id {
			continue
		}
		u, err := mcp.StoreURL(r.URL)
		if err != nil {
			break
		}
		origin, path := u, ""
		if i := strings.Index(u[strings.Index(u, "//")+2:], "/"); i >= 0 {
			cut := strings.Index(u, "//") + 2 + i
			origin, path = u[:cut], u[cut:]
		}
		if len(path) > 60 {
			path = path[:60] + "…"
		}
		return quoteOne(r.Name, 40) + " (" + origin + path + ")"
	}
	return quoteOne(id, 40)
}

// quoteOne puts an outside value on one line, shortened and quoted.
func quoteOne(s string, max int) string {
	s = strings.Join(strings.Fields(mcp.CleanText(s, max*4)), " ")
	if r := []rune(s); len(r) > max {
		s = string(r[:max]) + "…"
	}
	return "“" + s + "”"
}

func writeDialog(lang string, ch mcp.Change) mcpDialog {
	d := mcpTextDialog(lang, "write")
	t := mcpText[mcpLang(lang)]
	d.Message = fmt.Sprintf(t["writeBody"], quoteOne(ch.StoreName, 80)) + "\n\n" + ch.Target
	if len(ch.Lines) > 0 {
		d.Message += "\n" + strings.Join(ch.Lines, "\n")
	}
	if ch.Tool == "update_order_status" {
		d.Message += "\n\n" + t["writeEmail"]
	}
	return d
}

// runMcpStdio is `--mcp-stdio`: a stdio bridge for clients that only start commands. It reads
// STOREOS_MCP_URL and STOREOS_MCP_TOKEN; messages to stderr never include the token.
func runMcpStdio() int {
	err := mcp.RunStdio(context.Background(), os.Stdin, os.Stdout,
		os.Getenv("STOREOS_MCP_URL"), os.Getenv("STOREOS_MCP_TOKEN"))
	if err != nil {
		fmt.Fprintln(os.Stderr, "storeos --mcp-stdio:", err)
		return 1
	}
	return 0
}

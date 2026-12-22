package mcp

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"time"
)

// captureRelay returns a relay whose emitted requests arrive on the channel.
func captureRelay() (*EventRelay, chan RelayRequest) {
	ch := make(chan RelayRequest, 8)
	return NewEventRelay(func(r RelayRequest) { ch <- r }), ch
}

type callResult struct {
	raw json.RawMessage
	err error
}

func startCall(r *EventRelay, ctx context.Context) chan callResult {
	out := make(chan callResult, 1)
	go func() {
		raw, err := r.Call(ctx, RelayRequest{Op: OpOrdersGet, StoreID: "s1", Args: map[string]any{"id": 7}})
		out <- callResult{raw, err}
	}()
	return out
}

var hexID = regexp.MustCompile(`^[0-9a-f]{32}$`)

func TestRelayRoundTrip(t *testing.T) {
	r, emitted := captureRelay()
	res := startCall(r, context.Background())
	req := <-emitted
	if !hexID.MatchString(req.ID) || req.Op != OpOrdersGet || req.StoreID != "s1" {
		t.Fatalf("emitted %+v", req)
	}
	if !r.Respond(req.ID, true, `{"id":7}`, "") {
		t.Fatal("respond refused")
	}
	got := <-res
	if got.err != nil || string(got.raw) != `{"id":7}` {
		t.Fatalf("%s %v", got.raw, got.err)
	}
	// Ids are random per call.
	res2 := startCall(r, context.Background())
	req2 := <-emitted
	if req2.ID == req.ID {
		t.Fatal("id reused")
	}
	r.Respond(req2.ID, true, `{}`, "")
	<-res2
}

func TestRelayIgnoresUnknownAndDuplicateIds(t *testing.T) {
	r, emitted := captureRelay()
	res := startCall(r, context.Background())
	req := <-emitted
	for _, bad := range []string{"", "x", strings.Repeat("g", 32), strings.Repeat("a", 32), strings.ToUpper(req.ID) + "0", req.ID + " "} {
		if r.Respond(bad, true, `{"evil":1}`, "") {
			t.Errorf("id %q accepted", bad)
		}
	}
	if !r.Respond(req.ID, true, `{"id":7}`, "") {
		t.Fatal("first answer refused")
	}
	if r.Respond(req.ID, true, `{"id":8}`, "") {
		t.Fatal("second answer accepted")
	}
	if got := <-res; string(got.raw) != `{"id":7}` {
		t.Fatalf("result changed: %s", got.raw)
	}
}

func TestRelayTimeout(t *testing.T) {
	r, emitted := captureRelay()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Millisecond)
	defer cancel()
	res := startCall(r, ctx)
	req := <-emitted
	got := <-res
	if got.err == nil {
		t.Fatal("no error after the timeout")
	}
	if r.Respond(req.ID, true, `{}`, "") {
		t.Fatal("late answer accepted")
	}
	r.mu.Lock()
	n := len(r.pending)
	r.mu.Unlock()
	if n != 0 {
		t.Fatalf("%d pending left", n)
	}
}

func TestRelayOversizeResponse(t *testing.T) {
	r, emitted := captureRelay()
	res := startCall(r, context.Background())
	req := <-emitted
	big := `"` + strings.Repeat("a", MaxRelayResponse) + `"`
	if r.Respond(req.ID, true, big, "") {
		t.Fatal("oversized answer accepted")
	}
	if got := <-res; got.err == nil {
		t.Fatal("oversized answer did not fail the call")
	}
	// Exactly at the cap is fine.
	res = startCall(r, context.Background())
	req = <-emitted
	ok := `"` + strings.Repeat("a", MaxRelayResponse-2) + `"`
	if !r.Respond(req.ID, true, ok, "") {
		t.Fatal("answer at the cap refused")
	}
	if got := <-res; got.err != nil {
		t.Fatal(got.err)
	}
}

func TestRelayRejectsInvalidJSONAndHidesErrors(t *testing.T) {
	r, emitted := captureRelay()
	res := startCall(r, context.Background())
	req := <-emitted
	if r.Respond(req.ID, true, `{not json`, "") {
		t.Fatal("invalid JSON accepted")
	}
	if got := <-res; got.err == nil {
		t.Fatal("invalid JSON did not fail")
	}
	res = startCall(r, context.Background())
	req = <-emitted
	if !r.Respond(req.ID, false, `{"x":1}`, "secret ck_test detail") {
		t.Fatal("error answer refused")
	}
	got := <-res
	if got.err == nil || strings.Contains(got.err.Error(), "secret") || got.raw != nil {
		t.Fatalf("renderer error leaked: %v %s", got.err, got.raw)
	}
}

func TestRelayPendingCap(t *testing.T) {
	r := NewEventRelay(func(RelayRequest) {})
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	for range maxRelayPending {
		startCall(r, ctx)
	}
	deadline := time.Now().Add(2 * time.Second)
	for {
		r.mu.Lock()
		n := len(r.pending)
		r.mu.Unlock()
		if n == maxRelayPending || time.Now().After(deadline) {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if _, err := r.Call(ctx, RelayRequest{Op: OpStores}); err == nil {
		t.Fatal("call over the pending cap accepted")
	}
}

func TestLoadSavedMissingOrCorruptIsOff(t *testing.T) {
	dir := t.TempDir()
	if s := LoadSaved(filepath.Join(dir, "missing.json")); s.Config.StartAtLaunch || s.TokenEnc != "" || len(s.Config.StoreIDs) != 0 {
		t.Fatalf("missing file: %+v", s)
	}
	for name, body := range map[string]string{
		"garbage": "{{{",
		"array":   `[1,2]`,
		"wrong":   `{"config":{"start_at_launch":"yes"}}`,
		"big":     `{"config":{"start_at_launch":true},"x":"` + strings.Repeat("a", maxSavedFile) + `"}`,
	} {
		p := filepath.Join(dir, name+".json")
		_ = os.WriteFile(p, []byte(body), 0o600)
		if s := LoadSaved(p); s.Config.StartAtLaunch || s.TokenEnc != "" {
			t.Errorf("%s: %+v", name, s)
		}
	}
	// A directory or a symlink is not a settings file.
	if s := LoadSaved(dir); s.Config.StartAtLaunch {
		t.Error("directory loaded")
	}
	good := filepath.Join(dir, "good.json")
	_ = os.WriteFile(good, []byte(`{"config":{"start_at_launch":true,"port":80,"idle_minutes":1}}`), 0o600)
	link := filepath.Join(dir, "link.json")
	if os.Symlink(good, link) == nil {
		if s := LoadSaved(link); s.Config.StartAtLaunch {
			t.Error("symlink followed")
		}
	}
	// Values are normalized on load.
	s := LoadSaved(good)
	if !s.Config.StartAtLaunch || s.Config.Port != 0 || s.Config.IdleMinutes != 5 {
		t.Errorf("not normalized: %+v", s.Config)
	}
}

func TestSaveSavedIs0600AndAtomic(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "com.storeos.desktop")
	p := filepath.Join(dir, "mcp.json")
	want := Saved{Config: Config{StoreIDs: []string{"a"}, StartAtLaunch: true, IdleMinutes: 30}, TokenEnc: "enc"}
	if err := SaveSaved(p, want); err != nil {
		t.Fatal(err)
	}
	// Overwriting a file with loose permissions leaves a 0600 file.
	_ = os.Chmod(p, 0o644)
	if err := SaveSaved(p, want); err != nil {
		t.Fatal(err)
	}
	info, err := os.Stat(p)
	if err != nil {
		t.Fatal(err)
	}
	if runtime.GOOS != "windows" && info.Mode().Perm() != 0o600 {
		t.Fatalf("mode %v", info.Mode().Perm())
	}
	entries, _ := os.ReadDir(dir)
	if len(entries) != 1 {
		t.Fatalf("temp files left: %v", entries)
	}
	got := LoadSaved(p)
	if got.TokenEnc != "enc" || !got.Config.StartAtLaunch || len(got.Config.StoreIDs) != 1 {
		t.Fatalf("%+v", got)
	}
	// No token → the field is absent.
	_ = SaveSaved(p, Saved{Config: want.Config})
	raw, _ := os.ReadFile(p)
	if strings.Contains(string(raw), "token_enc") {
		t.Fatalf("empty token written: %s", raw)
	}
}

package main

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Open-WP-Club/StoreOS/internal/mcp"
)

// Full path: MCP client → loopback HTTP server → tools → event relay → fake renderer
// (answers mcp:call through the bound McpRespond, as the page does) → back to the client.
// Dialogs, keychain and clock are the fakes of mcp_test.go; nothing leaves loopback.

// fakeRenderer answers every mcp:call from fixtures, like src/components/McpRelay.tsx.
type fakeRenderer struct {
	mu      sync.Mutex
	app     *App
	answers map[mcp.Op]string
	ops     []mcp.Op
	silent  bool // a renderer that is gone: never answers
}

func (r *fakeRenderer) handle(req mcp.RelayRequest) {
	r.mu.Lock()
	r.ops = append(r.ops, req.Op)
	ans, silent := r.answers[req.Op], r.silent
	r.mu.Unlock()
	if !silent {
		r.app.McpRespond(req.ID, true, ans, "")
	}
}

func (r *fakeRenderer) seen(op mcp.Op) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	n := 0
	for _, o := range r.ops {
		if o == op {
			n++
		}
	}
	return n
}

func e2eFixture(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile("internal/mcp/testdata/" + name)
	if err != nil {
		t.Fatal(err)
	}
	return string(b)
}

// newE2EApp is newMcpTestApp with a renderer wired to the mcp:call event.
func newE2EApp(t *testing.T) (*App, *fakeMcp, *fakeRenderer) {
	t.Helper()
	a, f := newMcpTestApp(t)
	f.stores = "" // the renderer below answers
	order, prod := e2eFixture(t, "order.json"), e2eFixture(t, "product.json")
	r := &fakeRenderer{app: a, answers: map[mcp.Op]string{
		mcp.OpStores:      `[{"id":"s1","name":"Shop One","url":"https://s1.example"}]`,
		mcp.OpStoresAll:   `[{"id":"s1","name":"Shop One","url":"https://s1.example"}]`,
		mcp.OpOrdersGet:   order,
		mcp.OpSetStatus:   order,
		mcp.OpProductsGet: prod,
	}}
	d := f.deps()
	emit := d.emit
	d.emit = func(name string, data any) {
		emit(name, data)
		if req, ok := data.(mcp.RelayRequest); ok && name == "mcp:call" {
			go r.handle(req)
		}
	}
	c := newMcpControl(d)
	c.dialogTimeout = 2 * time.Second
	a.mcp = c
	t.Cleanup(func() { c.server.Stop("test") })
	return a, f, r
}

// rpc posts one JSON-RPC request as an MCP client would. code 0 = not reachable.
func rpc(port int, token, method, params string) (int, string) {
	body := `{"jsonrpc":"2.0","id":1,"method":"` + method + `"`
	if params != "" {
		body += `,"params":` + params
	}
	req, _ := http.NewRequest("POST", "http://127.0.0.1:"+strconv.Itoa(port)+"/mcp", strings.NewReader(body+"}"))
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	client := &http.Client{Timeout: 10 * time.Second, Transport: &http.Transport{DisableKeepAlives: true}}
	resp, err := client.Do(req)
	if err != nil {
		return 0, ""
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	return resp.StatusCode, string(b)
}

func callTool(t *testing.T, port int, token, name, args string) string {
	t.Helper()
	code, body := rpc(port, token, "tools/call", `{"name":"`+name+`","arguments":`+args+`}`)
	if code != 200 {
		t.Fatalf("%s → HTTP %d %s", name, code, body)
	}
	return body
}

const setStatusArgs = `{"store_id":"s1","order_id":4242,"status":"completed"}`

func TestFullPathReadOrder(t *testing.T) {
	a, f, r := newE2EApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, IdleMinutes: 30})
	st, tok := enabled(t, a, f)

	if code, body := rpc(st.Port, tok, "initialize", `{"protocolVersion":"2025-06-18"}`); code != 200 ||
		!strings.Contains(body, `"protocolVersion":"2025-06-18"`) || !strings.Contains(body, "untrusted") {
		t.Fatalf("initialize: %d %s", code, body)
	}
	_, list := rpc(st.Port, tok, "tools/list", "")
	if !strings.Contains(list, `"get_order"`) || strings.Contains(list, "update_order_status") {
		t.Fatalf("tools/list (writes off): %s", list)
	}

	body := callTool(t, st.Port, tok, "get_order", `{"store_id":"s1","order_id":4242}`)
	if r.seen(mcp.OpOrdersGet) != 1 {
		t.Fatalf("renderer ops: %v", r.ops)
	}
	if !strings.Contains(body, `"total":"65.00"`) || !strings.Contains(body, mcp.Notice) ||
		strings.Contains(body, `"isError":true`) {
		t.Fatalf("result: %s", body)
	}
	// Redaction on the wire: personal data off, no secrets, meta, keys or hidden characters.
	for _, bad := range []string{"SECRET", "Secretson", "jane.secret", "+359888", "Hidden Street",
		"203.0.113.77", "ck_test", "cs_test", "\u202e", `\u202e`, "\u0007", `\u0007`, "meta_data", tok} {
		if strings.Contains(body, bad) {
			t.Errorf("wire carries %q", bad)
		}
	}
	// A store outside the allow-list never reaches the renderer.
	before := len(r.ops)
	if body := callTool(t, st.Port, tok, "get_order", `{"store_id":"s2","order_id":4242}`); !strings.Contains(body, "store not allowed") {
		t.Fatalf("other store: %s", body)
	}
	if len(r.ops) != before {
		t.Fatal("renderer asked for a store that is not allowed")
	}
	if strings.Contains(f.visible(), tok) {
		t.Fatal("token in events, dialogs or logs")
	}
}

func TestFullPathWriteDeniedThenApproved(t *testing.T) {
	a, f, r := newE2EApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, AllowWrites: true, IdleMinutes: 30})
	st, tok := enabled(t, a, f)

	f.allow(false)
	if body := callTool(t, st.Port, tok, "update_order_status", setStatusArgs); !strings.Contains(body, "declined by the user") {
		t.Fatalf("denied: %s", body)
	}
	if r.seen(mcp.OpSetStatus) != 0 {
		t.Fatal("write sent after a refusal")
	}
	d := f.lastDialog()
	if !strings.Contains(d.Message, "Shop One") || !strings.Contains(d.Message, "processing → completed") {
		t.Fatalf("dialog: %q", d.Message)
	}

	f.advance(mcpCooldown) // a refusal pauses new dialogs
	f.allow(true)
	if body := callTool(t, st.Port, tok, "update_order_status", setStatusArgs); !strings.Contains(body, `"changed":true`) {
		t.Fatalf("approved: %s", body)
	}
	if n := r.seen(mcp.OpSetStatus); n != 1 {
		t.Fatalf("writes after one approval: %d", n)
	}
}

// Three refusals suspend writes; only a fresh explicit enable turns them back on (Batch F
// survivor: ResumeWrites on enable had no test).
func TestFullPathWritesResumeOnlyAfterExplicitEnable(t *testing.T) {
	a, f, r := newE2EApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, AllowWrites: true, StartAtLaunch: true, IdleMinutes: 30})
	st, tok := enabled(t, a, f)

	f.allow(false)
	for range 3 {
		callTool(t, st.Port, tok, "update_order_status", setStatusArgs)
	}
	suspended := func(when string) {
		t.Helper()
		if !a.McpStatus().WritesSuspended {
			t.Fatalf("%s: writes not suspended", when)
		}
		s := a.McpStatus()
		if _, list := rpc(s.Port, tok, "tools/list", ""); strings.Contains(list, "update_order_status") {
			t.Fatalf("%s: write tool listed", when)
		}
		f.allow(true)
		if body := callTool(t, s.Port, tok, "update_order_status", setStatusArgs); !strings.Contains(body, "changes are off") {
			t.Fatalf("%s: %s", when, body)
		}
	}
	suspended("after 3 refusals")

	// Not by an enable while running (a no-op) nor by an auto-start after unlock.
	f.advance(time.Minute)
	if _, err := a.McpEnable("en"); err != nil {
		t.Fatal(err)
	}
	suspended("after enable while running")
	a.McpLocked()
	if s := a.McpAutoStart(); !s.Running {
		t.Fatalf("auto start: %+v", s)
	}
	suspended("after lock + auto start")

	// Turn off, then on again with the dialog: writes work.
	a.McpDisable()
	f.advance(time.Minute)
	st, tok = enabled(t, a, f)
	if a.McpStatus().WritesSuspended {
		t.Fatal("still suspended after a fresh enable")
	}
	if body := callTool(t, st.Port, tok, "update_order_status", setStatusArgs); !strings.Contains(body, `"changed":true`) {
		t.Fatalf("after enable: %s", body)
	}
	if n := r.seen(mcp.OpSetStatus); n != 1 {
		t.Fatalf("writes: %d", n)
	}
}

// Every stop ends the session at once: the client's next call does not reach the renderer.
func TestFullPathStopsEndTheSession(t *testing.T) {
	bad := strings.Repeat("x", 43)
	for name, stop := range map[string]func(a *App, port int, f *fakeMcp){
		"locked":        func(a *App, _ int, _ *fakeMcp) { a.McpLocked() },
		"window-closed": func(a *App, _ int, _ *fakeMcp) { a.mcp.stop("window-closed") },
		"disabled":      func(a *App, _ int, _ *fakeMcp) { a.McpDisable() },
		"auth-failures": func(_ *App, port int, f *fakeMcp) {
			for i := range 20 {
				if i > 0 && i%5 == 0 {
					f.advance(61 * time.Second) // past each lockout
				}
				rpc(port, bad, "ping", "")
			}
		},
	} {
		t.Run(name, func(t *testing.T) {
			a, f, r := newE2EApp(t)
			configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, IdleMinutes: 30})
			st, tok := enabled(t, a, f)
			callTool(t, st.Port, tok, "get_order", `{"store_id":"s1","order_id":4242}`)
			stop(a, st.Port, f)
			if s := a.McpStatus(); s.Running || s.StopReason != name {
				t.Fatalf("%+v", s)
			}
			// The port may already be reused by a parallel test package: it must not answer us.
			if code, _ := rpc(st.Port, tok, "tools/call", `{"name":"get_order","arguments":{"store_id":"s1","order_id":4242}}`); code == 200 {
				t.Fatal("still serving")
			}
			if n := r.seen(mcp.OpOrdersGet); n != 1 {
				t.Fatalf("renderer reached after stop: %d", n)
			}
		})
	}
}

func TestFullPathRendererEventsCarryNoSecrets(t *testing.T) {
	a, f, _ := newE2EApp(t)
	configure(t, a, f, mcp.Config{StoreIDs: []string{"s1"}, AllowWrites: true, IdleMinutes: 30})
	st, tok := enabled(t, a, f)
	callTool(t, st.Port, tok, "update_order_status", setStatusArgs)
	f.mu.Lock()
	events := strings.Join(f.events, "\n")
	f.mu.Unlock()
	// The renderer gets only the fixed op table; audits carry no arguments.
	for _, e := range strings.Split(events, "\n") {
		name, raw, _ := strings.Cut(e, " ")
		if name == "mcp:audit" && strings.Contains(raw, "completed") {
			t.Errorf("audit carries arguments: %s", raw)
		}
		if name == "mcp:call" {
			var c mcp.RelayRequest
			if err := json.Unmarshal([]byte(raw), &c); err != nil || len(c.ID) != 32 {
				t.Errorf("call: %s", raw)
			}
		}
	}
	if strings.Contains(events, tok) {
		t.Fatal("token in events")
	}
}

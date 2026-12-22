package mcp

import (
	"strings"
	"testing"
	"time"
)

// Real Server + Tools + EventRelay with a fake renderer behind emit. The app-level full path
// (bound methods, dialogs, lock) is in the main package's mcp_e2e_test.go; these two need the
// package's unexported knobs (relay timeout, idle check).

func startFullPath(t *testing.T, answer func(RelayRequest, *EventRelay)) (*testServer, *Tools) {
	t.Helper()
	var relay *EventRelay
	relay = NewEventRelay(func(r RelayRequest) { go answer(r, relay) })
	tools := NewTools(relay, nil, func() Config { return withTestGrants(Config{StoreIDs: []string{"s1"}}) }, nil)
	return startServer(t, tools), tools
}

func TestFullPathRendererGone(t *testing.T) {
	ts, tools := startFullPath(t, func(RelayRequest, *EventRelay) {}) // never answers
	tools.readTimeout = 50 * time.Millisecond
	resp, body := ts.do(ts.req("POST", "/mcp",
		`{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_order","arguments":{"store_id":"s1","order_id":1}}}`, nil))
	if resp.StatusCode != 200 || !strings.Contains(body, `"isError":true`) || !strings.Contains(body, errNoAnswer) {
		t.Fatalf("%d %s", resp.StatusCode, body)
	}
	if ts.ping(nil) != 200 {
		t.Fatal("server stopped serving after a renderer timeout")
	}
}

func TestFullPathIdleStopsSession(t *testing.T) {
	order := fixture(t, "order.json")
	ts, _ := startFullPath(t, func(r RelayRequest, relay *EventRelay) {
		if r.Op == OpStores {
			relay.Respond(r.ID, true, `[{"id":"s1","name":"S","url":"https://s1.example"}]`, "")
			return
		}
		relay.Respond(r.ID, true, order, "")
	})
	call := `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"get_order","arguments":{"store_id":"s1","order_id":4242}}}`
	if _, body := ts.do(ts.req("POST", "/mcp", call, nil)); !strings.Contains(body, `\"total\":\"65.00\"`) {
		t.Fatalf("read: %s", body)
	}
	ts.clock.Add(31 * time.Minute)
	ts.s.checkIdle()
	if st := ts.s.Status(); st.Running || st.StopReason != "idle" {
		t.Fatalf("%+v", st)
	}
	if resp, err := ts.client.Do(ts.req("POST", "/mcp", call, nil)); err == nil {
		resp.Body.Close()
		if resp.StatusCode == 200 {
			t.Fatal("still serving after idle stop")
		}
	}
}

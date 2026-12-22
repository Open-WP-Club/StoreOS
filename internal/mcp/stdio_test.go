package mcp

import (
	"bytes"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"
)

func stdioURL(port int) string { return "http://127.0.0.1:" + strconv.Itoa(port) + "/mcp" }

func runStdio(t *testing.T, endpoint, token, input string) ([]map[string]any, string, error) {
	t.Helper()
	var out bytes.Buffer
	err := RunStdio(context.Background(), strings.NewReader(input), &out, endpoint, token)
	var lines []map[string]any
	for _, l := range strings.Split(strings.TrimRight(out.String(), "\n"), "\n") {
		if l == "" {
			continue
		}
		var m map[string]any
		if json.Unmarshal([]byte(l), &m) != nil {
			t.Fatalf("not one JSON object per line: %q", l)
		}
		lines = append(lines, m)
	}
	return lines, out.String(), err
}

func TestStdioRoundTrip(t *testing.T) {
	ts := startServer(t, nil)
	in := `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18"}}` + "\n" +
		"\r\n" + // blank lines are skipped
		`{"jsonrpc":"2.0","id":"b","method":"tools/list"}` + "\r\n"
	lines, raw, err := runStdio(t, stdioURL(ts.port), testToken, in)
	if err != nil || len(lines) != 2 {
		t.Fatalf("%v %q", err, raw)
	}
	if lines[0]["id"] != float64(1) || lines[1]["id"] != "b" || lines[0]["result"] == nil || lines[1]["result"] == nil {
		t.Fatalf("%q", raw)
	}
	if strings.Contains(raw, testToken) {
		t.Fatal("token in output")
	}
}

func TestStdioNotificationWritesNothing(t *testing.T) {
	ts := startServer(t, nil)
	lines, raw, err := runStdio(t, stdioURL(ts.port), testToken, `{"jsonrpc":"2.0","method":"notifications/initialized"}`)
	if err != nil || len(lines) != 0 || raw != "" {
		t.Fatalf("%v %q", err, raw)
	}
	// Even with the server down a notification gets no answer.
	ts.s.Stop("test")
	if _, raw, _ := runStdio(t, stdioURL(ts.port), testToken, `{"jsonrpc":"2.0","method":"x"}`); raw != "" {
		t.Fatalf("%q", raw)
	}
}

func TestStdioOnlyLoopbackEndpoint(t *testing.T) {
	var hits atomic.Int32
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: http.HandlerFunc(func(http.ResponseWriter, *http.Request) { hits.Add(1) })}
	go srv.Serve(ln)
	defer srv.Close()
	port := strconv.Itoa(ln.Addr().(*net.TCPAddr).Port)
	for _, endpoint := range []string{
		"http://example.com/mcp", "https://127.0.0.1:" + port + "/mcp", "http://127.0.0.1:" + port + "/other",
		"http://localhost:" + port + "/mcp", "http://127.0.0.1.evil.example:" + port + "/mcp",
		"http://user:pw@127.0.0.1:" + port + "/mcp", "http://127.0.0.1:" + port + "/mcp?x=1",
		"http://127.0.0.1:" + port + "/mcp#f", "http://127.0.0.1/mcp", "http://127.0.0.1:0/mcp",
		"http://127.0.0.1:99999/mcp", "http://127.0.0.1:0" + port + "/mcp", "http://[::1]:" + port + "/mcp",
		"http://127.0.0.2:" + port + "/mcp", "http://127.0.0.1:" + port + "/%6dcp", "", "127.0.0.1:" + port + "/mcp",
	} {
		_, raw, err := runStdio(t, endpoint, testToken, `{"jsonrpc":"2.0","id":1,"method":"ping"}`+"\n")
		if err == nil || raw != "" {
			t.Errorf("%q accepted", endpoint)
		}
		if err != nil && strings.Contains(err.Error(), testToken) {
			t.Error("token in error")
		}
	}
	if hits.Load() != 0 {
		t.Fatalf("%d requests left the shim", hits.Load())
	}
	if _, _, err := runStdio(t, "http://127.0.0.1:"+port+"/mcp", "short", ""); err == nil {
		t.Fatal("short token accepted")
	}
}

func TestStdioNoRedirects(t *testing.T) {
	var followed atomic.Int32
	ln, _ := net.Listen("tcp", "127.0.0.1:0")
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/mcp" {
			followed.Add(1)
			return
		}
		http.Redirect(w, r, "/elsewhere", http.StatusTemporaryRedirect)
	})}
	go srv.Serve(ln)
	defer srv.Close()
	lines, raw, err := runStdio(t, stdioURL(ln.Addr().(*net.TCPAddr).Port), testToken, `{"jsonrpc":"2.0","id":3,"method":"ping"}`)
	if err != nil || followed.Load() != 0 || len(lines) != 1 || lines[0]["error"] == nil || lines[0]["id"] != float64(3) {
		t.Fatalf("%v followed=%d %q", err, followed.Load(), raw)
	}
}

func TestStdioServerDownIsJSONRPCError(t *testing.T) {
	ts := startServer(t, nil)
	port := ts.port
	ts.s.Stop("test")
	lines, raw, err := runStdio(t, stdioURL(port), testToken, `{"jsonrpc":"2.0","id":"q7","method":"ping"}`+"\n"+`{"jsonrpc":"2.0","id":8,"method":"ping"}`)
	if err != nil || len(lines) != 2 {
		t.Fatalf("%v %q", err, raw)
	}
	for i, want := range []any{"q7", float64(8)} {
		e, _ := lines[i]["error"].(map[string]any)
		if lines[i]["id"] != want || e == nil || e["code"] != float64(codeInternal) || lines[i]["jsonrpc"] != "2.0" {
			t.Fatalf("%q", raw)
		}
	}
	// A wrong token is an error with the id too, and never echoes the token.
	ts2 := startServer(t, nil)
	lines, raw, _ = runStdio(t, stdioURL(ts2.port), strings.Repeat("z", 40), `{"jsonrpc":"2.0","id":5,"method":"ping"}`)
	if len(lines) != 1 || lines[0]["id"] != float64(5) || !strings.Contains(raw, "401") || strings.Contains(raw, "zzzz") {
		t.Fatalf("%q", raw)
	}
	// Garbage in, server down: error with id null.
	lines, _, _ = runStdio(t, stdioURL(port), testToken, `{not json`)
	if len(lines) != 1 || lines[0]["id"] != nil || lines[0]["error"] == nil {
		t.Fatalf("%v", lines)
	}
}

func TestStdioLineCap(t *testing.T) {
	ts := startServer(t, nil)
	huge := `{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":"` + strings.Repeat("a", MaxBody+10) + `"}}`
	in := huge + "\n" + `{"jsonrpc":"2.0","id":2,"method":"ping"}` + "\n"
	lines, raw, err := runStdio(t, stdioURL(ts.port), testToken, in)
	if err != nil || len(lines) != 2 {
		t.Fatalf("%v %d lines", err, len(lines))
	}
	if e, _ := lines[0]["error"].(map[string]any); e == nil || e["code"] != float64(codeInvalidRequest) {
		t.Fatalf("%.200q", raw)
	}
	if lines[1]["id"] != float64(2) || lines[1]["result"] == nil {
		t.Fatalf("process did not continue: %.300q", raw)
	}
	// Exactly MaxBody bytes still goes through to the server (which decides about it).
	exact := `{"jsonrpc":"2.0","id":4,"method":"ping","params":{"x":"`
	exact += strings.Repeat("a", MaxBody-len(exact)-3) + `"}}`
	if len(exact) != MaxBody {
		t.Fatal(len(exact))
	}
	lines, _, _ = runStdio(t, stdioURL(ts.port), testToken, exact+"\n")
	if len(lines) != 1 || lines[0]["id"] != float64(4) {
		t.Fatalf("%v", lines)
	}
}

package mcp

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"errors"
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

// fakePort is a listener that is not StoreOS. It records every Authorization header it sees.
// prove: answer the identity check correctly (as if it knew the token); replay: answer with a
// proof for a different nonce.
func fakePort(t *testing.T, handle func(w http.ResponseWriter, r *http.Request)) (port int, auth *atomic.Int32) {
	t.Helper()
	auth = &atomic.Int32{}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	srv := &http.Server{Handler: http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "" {
			auth.Add(1)
		}
		handle(w, r)
	})}
	go srv.Serve(ln)
	t.Cleanup(func() { srv.Close() })
	return ln.Addr().(*net.TCPAddr).Port, auth
}

func proveFor(token string, w http.ResponseWriter, r *http.Request) {
	var m identityMessage
	_ = json.NewDecoder(r.Body).Decode(&m)
	nonce, _ := DecodeNonce(m.Nonce)
	_ = json.NewEncoder(w).Encode(identityMessage{Proof: base64.RawURLEncoding.EncodeToString(IdentityProof(IdentityKey(token), nonce))})
}

func TestStdioWrongServerNeverGetsToken(t *testing.T) {
	ping := `{"jsonrpc":"2.0","id":3,"method":"ping"}` + "\n"
	var oldNonceProof atomic.Value
	cases := map[string]func(w http.ResponseWriter, r *http.Request){
		"answers 200 to everything": func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{"jsonrpc":"2.0","id":3,"result":{}}`)) },
		"no identity endpoint":      func(w http.ResponseWriter, r *http.Request) { http.NotFound(w, r) },
		"redirects": func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, "/elsewhere", http.StatusTemporaryRedirect)
		},
		"wrong key":   func(w http.ResponseWriter, r *http.Request) { proveFor(strings.Repeat("k", 43), w, r) },
		"empty proof": func(w http.ResponseWriter, r *http.Request) { w.Write([]byte(`{"proof":""}`)) },
		"replayed proof": func(w http.ResponseWriter, r *http.Request) {
			// a proof the real server once gave for another nonce
			if v, ok := oldNonceProof.Load().(string); ok {
				w.Write([]byte(`{"proof":"` + v + `"}`))
			}
		},
	}
	old := make([]byte, 32)
	oldNonceProof.Store(base64.RawURLEncoding.EncodeToString(IdentityProof(IdentityKey(testToken), old)))
	for name, h := range cases {
		port, auth := fakePort(t, h)
		_, raw, err := runStdio(t, stdioURL(port), testToken, ping)
		if !errors.Is(err, errNotStoreOS) || auth.Load() != 0 || raw != "" {
			t.Errorf("%s: err=%v bearer sent %d times, out %q", name, err, auth.Load(), raw)
		}
		if err != nil && strings.Contains(err.Error(), testToken) {
			t.Errorf("%s: token in error", name)
		}
	}
	// A server that proves itself but then redirects: no redirect is followed.
	var followed atomic.Int32
	port, _ := fakePort(t, func(w http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case IdentityPath:
			proveFor(testToken, w, r)
		case "/mcp":
			http.Redirect(w, r, "/elsewhere", http.StatusTemporaryRedirect)
		default:
			followed.Add(1)
		}
	})
	lines, raw, err := runStdio(t, stdioURL(port), testToken, ping)
	if err != nil || followed.Load() != 0 || len(lines) != 1 || lines[0]["error"] == nil || lines[0]["id"] != float64(3) {
		t.Fatalf("%v followed=%d %q", err, followed.Load(), raw)
	}
}

func TestIdentityEndpoint(t *testing.T) {
	ts := startServer(t, nil)
	post := func(body string, edit func(*http.Request)) (int, string) {
		r := ts.req("POST", IdentityPath, body, func(r *http.Request) {
			r.Header.Del("Authorization")
			if edit != nil {
				edit(r)
			}
		})
		resp, b := ts.do(r)
		return resp.StatusCode, b
	}
	nonce := make([]byte, 16)
	enc := base64.RawURLEncoding.EncodeToString(nonce)
	code, body := post(`{"nonce":"`+enc+`"}`, nil)
	var m identityMessage
	_ = json.Unmarshal([]byte(body), &m)
	if code != 200 || m.Proof != base64.RawURLEncoding.EncodeToString(IdentityProof(IdentityKey(testToken), nonce)) {
		t.Fatalf("%d %s", code, body)
	}
	if strings.Contains(body, testToken) {
		t.Fatal("token in proof response")
	}
	// The key is derived: the proof is not an HMAC keyed by the raw token.
	raw := hmacRaw(testToken, nonce)
	if m.Proof == raw {
		t.Fatal("raw token used as the HMAC key")
	}
	for name, b := range map[string]string{
		"short":    `{"nonce":"` + base64.RawURLEncoding.EncodeToString(make([]byte, 15)) + `"}`,
		"long":     `{"nonce":"` + base64.RawURLEncoding.EncodeToString(make([]byte, 65)) + `"}`,
		"padded":   `{"nonce":"` + base64.URLEncoding.EncodeToString(make([]byte, 16)) + `"}`,
		"std b64":  `{"nonce":"+++++++++++++++++++++w"}`,
		"empty":    `{}`,
		"extra":    `{"nonce":"` + enc + `","x":1}`,
		"trailing": `{"nonce":"` + enc + `"}{}`,
		"number":   `{"nonce":5}`,
		"huge":     `{"nonce":"` + strings.Repeat("A", 2000) + `"}`,
	} {
		if c, _ := post(b, nil); c == 200 {
			t.Errorf("%s accepted", name)
		}
	}
	// Same front checks as /mcp.
	if c, _ := post(`{"nonce":"`+enc+`"}`, func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }); c != 403 {
		t.Errorf("origin → %d", c)
	}
	if c, _ := post(`{"nonce":"`+enc+`"}`, func(r *http.Request) { r.Host = "evil.example" }); c != 403 {
		t.Errorf("host → %d", c)
	}
	if c, _ := post(`{"nonce":"`+enc+`"}`, func(r *http.Request) { r.Header.Set("Content-Type", "text/plain") }); c != 415 {
		t.Errorf("content type → %d", c)
	}
	if c := ts.code("GET", IdentityPath, "", nil); c != 405 {
		t.Errorf("GET → %d", c)
	}
	// Never an auth failure, however many; but rate limited.
	limited := false
	for range 40 {
		c, _ := post(`{"nonce":"`+enc+`"}`, nil)
		limited = limited || c == 429
	}
	if st := ts.s.Status(); st.AuthFailures != 0 || !st.Running {
		t.Fatalf("identity counted as auth failure: %+v", st)
	}
	if !limited {
		t.Fatal("identity not rate limited")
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
	// A wrong token cannot pass the identity check: the shim stops, the bearer is never sent.
	ts2 := startServer(t, nil)
	_, raw, err = runStdio(t, stdioURL(ts2.port), strings.Repeat("z", 40), `{"jsonrpc":"2.0","id":5,"method":"ping"}`)
	if !errors.Is(err, errNotStoreOS) || raw != "" || strings.Contains(err.Error(), "zzzz") || ts2.s.Status().AuthFailures != 0 {
		t.Fatalf("%v %q", err, raw)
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

func hmacRaw(token string, nonce []byte) string {
	m := hmac.New(sha256.New, []byte(token))
	m.Write([]byte(identityMsgLabel))
	m.Write(nonce)
	return base64.RawURLEncoding.EncodeToString(m.Sum(nil))
}

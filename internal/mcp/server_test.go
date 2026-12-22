package mcp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"go/ast"
	"go/parser"
	"go/token"
	"io"
	"log"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"reflect"
	"slices"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// Fake token, test only.
const testToken = "test_token_0123456789_abcdefghijklmnopqrstuv"

type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) Now() time.Time { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *fakeClock) Add(d time.Duration) {
	c.mu.Lock()
	c.t = c.t.Add(d)
	c.mu.Unlock()
}

type testServer struct {
	t      *testing.T
	s      *Server
	clock  *fakeClock
	port   int
	client *http.Client
	mu     sync.Mutex
	status []Status
}

func startServer(t *testing.T, tools ToolCaller) *testServer {
	t.Helper()
	if tools == nil {
		tools = &fakeTools{}
	}
	ts := &testServer{t: t, clock: &fakeClock{t: time.Date(2026, 12, 22, 10, 0, 0, 0, time.UTC)}}
	ts.s = NewServer(tools, Options{Version: "test", Now: ts.clock.Now, OnStatus: func(st Status) {
		ts.mu.Lock()
		ts.status = append(ts.status, st)
		ts.mu.Unlock()
	}})
	port, err := ts.s.Start(0, testToken, 30*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	ts.port = port
	ts.client = &http.Client{Transport: &http.Transport{DisableKeepAlives: true}, Timeout: 5 * time.Second}
	t.Cleanup(func() { ts.s.Stop("test") })
	return ts
}

func (ts *testServer) url(path string) string {
	return "http://127.0.0.1:" + strconv.Itoa(ts.port) + path
}

const pingBody = `{"jsonrpc":"2.0","id":1,"method":"ping"}`

// req builds a valid request that the edit func can break.
func (ts *testServer) req(method, path, body string, edit func(*http.Request)) *http.Request {
	r, err := http.NewRequest(method, ts.url(path), strings.NewReader(body))
	if err != nil {
		ts.t.Fatal(err)
	}
	r.Header.Set("Content-Type", "application/json")
	r.Header.Set("Authorization", "Bearer "+testToken)
	if edit != nil {
		edit(r)
	}
	return r
}

// do sends the request and checks the headers every response must (and must never) have.
func (ts *testServer) do(r *http.Request) (*http.Response, string) {
	ts.t.Helper()
	resp, err := ts.client.Do(r)
	if err != nil {
		ts.t.Fatal(err)
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	for k := range resp.Header {
		if strings.HasPrefix(strings.ToLower(k), "access-control-") {
			ts.t.Errorf("CORS header %s on %s %s", k, r.Method, r.URL)
		}
	}
	if resp.Header.Get("Cache-Control") != "no-store" || resp.Header.Get("X-Content-Type-Options") != "nosniff" {
		ts.t.Errorf("missing no-store/nosniff: %v", resp.Header)
	}
	if strings.Contains(string(b), testToken) {
		ts.t.Error("token in response body")
	}
	return resp, string(b)
}

func (ts *testServer) code(method, path, body string, edit func(*http.Request)) int {
	ts.t.Helper()
	resp, _ := ts.do(ts.req(method, path, body, edit))
	return resp.StatusCode
}

func (ts *testServer) ping(edit func(*http.Request)) int {
	ts.t.Helper()
	return ts.code("POST", "/mcp", pingBody, edit)
}

func TestHappyPath(t *testing.T) {
	ts := startServer(t, nil)
	resp, body := ts.do(ts.req("POST", "/mcp", pingBody, nil))
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "application/json" || !strings.Contains(body, `"result":{}`) {
		t.Fatalf("%d %v %s", resp.StatusCode, resp.Header, body)
	}
	// Only the literal address: localhost may resolve to [::1], which another user can hold.
	if c := ts.ping(func(r *http.Request) { r.Host = "localhost:" + strconv.Itoa(ts.port) }); c != 403 {
		t.Fatalf("localhost:<port> → %d", c)
	}
	if ts.ping(func(r *http.Request) { r.Header.Set("MCP-Protocol-Version", "2025-06-18") }) != 200 {
		t.Fatal("supported protocol header")
	}
}

func TestNotificationIs202(t *testing.T) {
	ts := startServer(t, nil)
	resp, body := ts.do(ts.req("POST", "/mcp", `{"jsonrpc":"2.0","method":"notifications/initialized"}`, nil))
	if resp.StatusCode != 202 || body != "" {
		t.Fatalf("%d %q", resp.StatusCode, body)
	}
}

func TestListensOnLoopbackOnly(t *testing.T) {
	if Host != "127.0.0.1" {
		t.Fatal("Host must be the constant 127.0.0.1")
	}
	ts := startServer(t, nil)
	c, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(ts.port))
	if err != nil {
		t.Fatal(err)
	}
	c.Close()
	// Every other local address must refuse.
	addrs, _ := net.InterfaceAddrs()
	for _, a := range addrs {
		ipn, ok := a.(*net.IPNet)
		if !ok || ipn.IP.IsLoopback() || ipn.IP.IsLinkLocalUnicast() {
			continue
		}
		if c, err := net.DialTimeout("tcp", net.JoinHostPort(ipn.IP.String(), strconv.Itoa(ts.port)), time.Second); err == nil {
			c.Close()
			t.Errorf("reachable on %s", ipn.IP)
		}
	}
	if c, err := net.DialTimeout("tcp", "[::1]:"+strconv.Itoa(ts.port), time.Second); err == nil {
		c.Close()
		t.Error("reachable on ::1")
	}
}

func TestStartValidatesArguments(t *testing.T) {
	s := NewServer(&fakeTools{}, Options{})
	for _, tc := range []struct {
		port  int
		token string
		idle  time.Duration
	}{{80, testToken, time.Minute}, {65536, testToken, time.Minute}, {-1, testToken, time.Minute}, {0, "abc12", time.Minute}, {0, "", time.Minute}, {0, testToken, 0}} {
		if _, err := s.Start(tc.port, tc.token, tc.idle); err == nil {
			s.Stop("x")
			t.Errorf("accepted %+v", tc)
		} else if tc.token != "" && strings.Contains(err.Error(), tc.token) {
			t.Error("token in error")
		}
	}
	if _, err := s.Start(0, testToken, time.Minute); err != nil {
		t.Fatal(err)
	}
	defer s.Stop("x")
	if _, err := s.Start(0, testToken, time.Minute); err == nil {
		t.Fatal("second Start while running")
	}
}

func TestRejectsForeignHost(t *testing.T) {
	ts := startServer(t, nil)
	p := strconv.Itoa(ts.port)
	for _, host := range []string{"evil.example:" + p, "127.0.0.1:" + strconv.Itoa(ts.port+1), "localhost.evil.example:" + p, "127.0.0.1", "localhost", "[::1]:" + p, "127.0.0.2:" + p, "LOCALHOST:" + p, "0.0.0.0:" + p} {
		if c := ts.ping(func(r *http.Request) { r.Host = host }); c != 403 {
			t.Errorf("%s → %d", host, c)
		}
	}
}

func TestRejectsBrowserRequests(t *testing.T) {
	ts := startServer(t, nil)
	for _, h := range [][2]string{
		{"Origin", "http://127.0.0.1:" + strconv.Itoa(ts.port)},
		{"Origin", "null"},
		{"Origin", ""},
		{"Sec-Fetch-Site", "same-origin"},
		{"Sec-Fetch-Mode", "cors"},
	} {
		if c := ts.ping(func(r *http.Request) { r.Header[h[0]] = []string{h[1]} }); c != 403 {
			t.Errorf("%s: %q → %d", h[0], h[1], c)
		}
	}
}

func TestNoCORSHeadersEvenOnOptions(t *testing.T) {
	ts := startServer(t, nil)
	resp, _ := ts.do(ts.req("OPTIONS", "/mcp", "", func(r *http.Request) {
		r.Header.Set("Access-Control-Request-Method", "POST")
	}))
	if resp.StatusCode != 405 || resp.Header.Get("Allow") != "POST" {
		t.Fatalf("%d %v", resp.StatusCode, resp.Header)
	}
	// Preflight from a page: blocked before anything else; do() asserts no Access-Control-*.
	if c := ts.code("OPTIONS", "/mcp", "", func(r *http.Request) { r.Header.Set("Origin", "https://evil.example") }); c != 403 {
		t.Fatalf("preflight → %d", c)
	}
	// "OPTIONS *" must not be answered by net/http's built-in handler.
	conn, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(ts.port))
	if err != nil {
		t.Fatal(err)
	}
	defer conn.Close()
	fmt.Fprintf(conn, "OPTIONS * HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nConnection: close\r\n\r\n", ts.port)
	resp, err = http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		t.Fatal(err)
	}
	if resp.StatusCode != 404 {
		t.Fatalf("OPTIONS * → %d", resp.StatusCode)
	}
}

func TestPathMustBeExact(t *testing.T) {
	ts := startServer(t, nil)
	for _, p := range []string{"/", "/mcp/", "/MCP", "/mcp/x", "/%6dcp", "/sse", "/messages"} {
		if c := ts.ping(func(r *http.Request) {
			r.URL.Path, r.URL.RawPath = p, ""
			r.URL.Opaque = "//127.0.0.1:" + strconv.Itoa(ts.port) + p
		}); c != 404 {
			t.Errorf("%s → %d", p, c)
		}
	}
}

func TestRequiresJSONContentType(t *testing.T) {
	ts := startServer(t, nil)
	for _, ct := range []string{"text/plain", "application/x-www-form-urlencoded", "multipart/form-data; boundary=x", "application/json; charset=latin1", "application/json; x=y", "application/jsonx", ""} {
		if c := ts.ping(func(r *http.Request) { r.Header.Set("Content-Type", ct) }); c != 415 {
			t.Errorf("%q → %d", ct, c)
		}
	}
	if c := ts.ping(func(r *http.Request) { r.Header.Del("Content-Type") }); c != 415 {
		t.Errorf("missing → %d", c)
	}
	if c := ts.ping(func(r *http.Request) { r.Header["Content-Type"] = []string{"application/json", "text/plain"} }); c != 415 {
		t.Errorf("two headers → %d", c)
	}
	if c := ts.ping(func(r *http.Request) { r.Header.Set("Content-Type", "application/json; charset=UTF-8") }); c != 200 {
		t.Errorf("charset utf-8 → %d", c)
	}
}

func TestBadOrMissingTokenIs401(t *testing.T) {
	ts := startServer(t, nil)
	for name, edit := range map[string]func(*http.Request){
		"missing":    func(r *http.Request) { r.Header.Del("Authorization") },
		"bad":        func(r *http.Request) { r.Header.Set("Authorization", "Bearer x") },
		"basic":      func(r *http.Request) { r.SetBasicAuth("u", testToken) },
		"case":       func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+strings.ToUpper(testToken)) },
		"bare token": func(r *http.Request) { r.Header.Set("Authorization", testToken) },
		"prefix":     func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+testToken[:len(testToken)-1]) },
		"suffix":     func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+testToken+"x") },
		"two":        func(r *http.Request) { r.Header.Add("Authorization", "Bearer x") },
	} {
		ts.clock.Add(2 * lockoutWindow) // keep the lockout out of this test
		resp, _ := ts.do(ts.req("POST", "/mcp", pingBody, edit))
		if resp.StatusCode != 401 || resp.Header.Get("WWW-Authenticate") != "Bearer" {
			t.Errorf("%s → %d %v", name, resp.StatusCode, resp.Header)
		}
	}
}

func TestTokenInQueryIsRejected(t *testing.T) {
	ts := startServer(t, nil)
	for _, path := range []string{"/mcp?token=" + testToken, "/mcp?", "/mcp?a=1"} {
		if c := ts.ping(func(r *http.Request) {
			r.Header.Del("Authorization")
			u := *r.URL
			parsed, _ := u.Parse(ts.url(path))
			r.URL = parsed
		}); c != 400 {
			t.Errorf("%s → %d", path, c)
		}
	}
	// Even with a good header the query string is refused.
	if c := ts.code("POST", "/mcp?x=1", pingBody, nil); c != 400 {
		t.Errorf("good header + query → %d", c)
	}
}

func bad(r *http.Request) { r.Header.Set("Authorization", "Bearer wrong") }

func TestLockoutAfterFiveFailuresInAMinute(t *testing.T) {
	ts := startServer(t, nil)
	for i := range 4 {
		if c := ts.ping(bad); c != 401 {
			t.Fatalf("failure %d → %d", i+1, c)
		}
	}
	if c := ts.ping(nil); c != 200 {
		t.Fatalf("4 failures must not lock: %d", c)
	}
	if c := ts.ping(bad); c != 401 {
		t.Fatalf("5th → %d", c)
	}
	resp, _ := ts.do(ts.req("POST", "/mcp", pingBody, nil))
	if resp.StatusCode != 429 || resp.Header.Get("Retry-After") == "" {
		t.Fatalf("good token during lockout → %d %v", resp.StatusCode, resp.Header)
	}
	ts.clock.Add(59 * time.Second)
	if c := ts.ping(nil); c != 429 {
		t.Fatalf("still locked → %d", c)
	}
	ts.clock.Add(2 * time.Second)
	if c := ts.ping(nil); c != 200 {
		t.Fatalf("after 61s → %d", c)
	}
	// Failures older than the window do not count.
	for range 4 {
		ts.ping(bad)
	}
	ts.clock.Add(61 * time.Second)
	ts.ping(bad)
	if c := ts.ping(nil); c != 200 {
		t.Fatalf("stale failures counted: %d", c)
	}
}

func TestStopsAfterTwentyFailures(t *testing.T) {
	ts := startServer(t, nil)
	for i := range 20 {
		if i > 0 && i%5 == 0 {
			ts.clock.Add(61 * time.Second)
		}
		// Every answer, the 20th included, is a 401. The server publishes the stopped status
		// before writing the 20th, so that response is the sync point: no sleep, no polling.
		if c := ts.ping(bad); c != 401 {
			t.Fatalf("failure %d → %d", i+1, c)
		}
	}
	st := ts.s.Status()
	if st.Running || st.StopReason != "auth-failures" || st.AuthFailures != 20 {
		t.Fatalf("%+v", st)
	}
	ts.mu.Lock()
	seen := slices.Clone(ts.status)
	ts.mu.Unlock()
	if len(seen) != 2 || !seen[0].Running || seen[1].Running || seen[1].StopReason != "auth-failures" || seen[1].AuthFailures != 20 {
		t.Fatalf("OnStatus %+v", seen)
	}
	if _, err := ts.client.Do(ts.req("POST", "/mcp", pingBody, nil)); err == nil {
		t.Fatal("still serving after auth-failures stop")
	}
}

func TestRateLimit(t *testing.T) {
	ts := startServer(t, nil)
	for i := range 20 {
		if c := ts.ping(nil); c != 200 {
			t.Fatalf("call %d → %d", i+1, c)
		}
	}
	resp, _ := ts.do(ts.req("POST", "/mcp", pingBody, nil))
	if resp.StatusCode != 429 || resp.Header.Get("Retry-After") != "1" {
		t.Fatalf("21st → %d", resp.StatusCode)
	}
	ts.clock.Add(time.Second)
	if c := ts.ping(nil); c != 200 {
		t.Fatalf("after 1s refill → %d", c)
	}
	if c := ts.ping(nil); c != 429 {
		t.Fatalf("refill is 1/s → %d", c)
	}
	ts.clock.Add(time.Hour)
	for range 20 {
		ts.ping(nil)
	}
	if c := ts.ping(nil); c != 429 {
		t.Fatalf("burst must stay capped at 20 → %d", c)
	}
}

func TestBodyCap(t *testing.T) {
	ts := startServer(t, nil)
	pad := func(n int) string { return pingBody[:len(pingBody)-1] + strings.Repeat(" ", n-len(pingBody)) + "}" }
	if c := ts.code("POST", "/mcp", pad(MaxBody), nil); c != 200 {
		t.Fatalf("MaxBody → %d", c)
	}
	if c := ts.rawPost(fmt.Sprintf("Content-Length: %d\r\n", MaxBody+1), pad(MaxBody+1)); c != 413 {
		t.Fatalf("MaxBody+1 → %d", c)
	}
	// Chunked (no Content-Length) is capped while reading.
	body := pad(MaxBody + 1)
	if c := ts.rawPost("Transfer-Encoding: chunked\r\n", fmt.Sprintf("%x\r\n%s\r\n0\r\n\r\n", len(body), body)); c != 413 {
		t.Fatalf("chunked → %d", c)
	}
}

// rawPost writes the request while reading the answer, so an early 413 is seen, not a broken pipe.
func (ts *testServer) rawPost(extraHeaders, body string) int {
	ts.t.Helper()
	conn, err := net.Dial("tcp", "127.0.0.1:"+strconv.Itoa(ts.port))
	if err != nil {
		ts.t.Fatal(err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
	go func() {
		_, _ = fmt.Fprintf(conn, "POST /mcp HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nAuthorization: Bearer %s\r\nContent-Type: application/json\r\n%s\r\n%s",
			ts.port, testToken, extraHeaders, body)
	}()
	resp, err := http.ReadResponse(bufio.NewReader(conn), nil)
	if err != nil {
		ts.t.Fatal(err)
	}
	resp.Body.Close()
	return resp.StatusCode
}

type blockingTools struct {
	fakeTools
	entered chan struct{}
	release chan struct{}
	panicky bool
}

func (b *blockingTools) Call(ctx context.Context, name string, args json.RawMessage) ToolResult {
	if b.panicky {
		panic("boom " + testToken)
	}
	b.entered <- struct{}{}
	select {
	case <-b.release:
	case <-ctx.Done():
	}
	return ToolResult{Content: []TextContent{{Type: "text", Text: "done"}}}
}

const callBody = `{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"slow"}}`

func TestConcurrencyCap(t *testing.T) {
	tools := &blockingTools{entered: make(chan struct{}, 8), release: make(chan struct{})}
	ts := startServer(t, tools)
	var wg sync.WaitGroup
	codes := make(chan int, 4)
	for range 4 {
		wg.Go(func() {
			resp, err := ts.client.Do(ts.req("POST", "/mcp", callBody, nil))
			if err != nil {
				codes <- -1
				return
			}
			resp.Body.Close()
			codes <- resp.StatusCode
		})
	}
	for range 4 {
		<-tools.entered
	}
	if c := ts.code("POST", "/mcp", callBody, nil); c != 503 {
		t.Errorf("5th in-flight → %d", c)
	}
	close(tools.release)
	wg.Wait()
	close(codes)
	for c := range codes {
		if c != 200 {
			t.Errorf("in-flight call → %d", c)
		}
	}
	if c := ts.code("POST", "/mcp", callBody, nil); c != 200 {
		t.Errorf("after release → %d", c)
	}
}

func TestConnectionCap(t *testing.T) {
	ts := startServer(t, nil)
	addr := "127.0.0.1:" + strconv.Itoa(ts.port)
	var idle []net.Conn
	for range maxConns {
		c, err := net.Dial("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		idle = append(idle, c)
	}
	defer func() {
		for _, c := range idle {
			c.Close()
		}
	}()
	deadline := time.Now().Add(2 * time.Second)
	for ts.s.Status().Connections != maxConns && time.Now().Before(deadline) {
		time.Sleep(5 * time.Millisecond)
	}
	if n := ts.s.Status().Connections; n != maxConns {
		t.Fatalf("Connections = %d", n)
	}

	done := make(chan int, 1)
	go func() {
		resp, err := ts.client.Do(ts.req("POST", "/mcp", pingBody, nil))
		if err != nil {
			done <- -1
			return
		}
		resp.Body.Close()
		done <- resp.StatusCode
	}()
	select {
	case c := <-done:
		t.Fatalf("9th connection served (%d)", c)
	case <-time.After(300 * time.Millisecond):
	}
	idle[0].Close()
	select {
	case c := <-done:
		if c != 200 {
			t.Fatalf("after a slot freed → %d", c)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("9th connection never served")
	}
}

func TestServerTimeoutsAndLimits(t *testing.T) {
	ts := startServer(t, nil)
	ts.s.mu.Lock()
	srv := ts.s.cur.srv
	ts.s.mu.Unlock()
	if srv.ReadHeaderTimeout != 2*time.Second || srv.ReadTimeout != 10*time.Second || srv.WriteTimeout != 120*time.Second ||
		srv.IdleTimeout != 5*time.Second || srv.MaxHeaderBytes != 16<<10 || srv.ErrorLog == nil || !srv.DisableGeneralOptionsHandler {
		t.Fatalf("%+v", srv)
	}
	// Oversized headers are refused by net/http itself (its own 431, before the handler).
	resp, err := ts.client.Do(ts.req("POST", "/mcp", pingBody, func(r *http.Request) { r.Header.Set("X-Big", strings.Repeat("a", 32<<10)) }))
	if err != nil {
		t.Fatal(err)
	}
	resp.Body.Close()
	if resp.StatusCode != 431 || resp.Header.Get("Access-Control-Allow-Origin") != "" {
		t.Fatalf("big header → %d", resp.StatusCode)
	}
}

func TestIdleStop(t *testing.T) {
	ts := startServer(t, nil)
	ts.clock.Add(20 * time.Minute)
	if ts.ping(nil) != 200 { // activity moves the idle deadline
		t.Fatal("ping")
	}
	ts.clock.Add(29 * time.Minute)
	ts.s.checkIdle()
	if !ts.s.Status().Running {
		t.Fatal("stopped before idle")
	}
	// Failed requests are not activity.
	ts.ping(bad)
	ts.clock.Add(time.Minute + time.Second)
	ts.s.checkIdle()
	st := ts.s.Status()
	if st.Running || st.StopReason != "idle" {
		t.Fatalf("%+v", st)
	}
}

func TestStopClosesListener(t *testing.T) {
	ts := startServer(t, nil)
	addr := "127.0.0.1:" + strconv.Itoa(ts.port)
	ts.s.Stop("disabled")
	ts.s.Stop("again")
	if st := ts.s.Status(); st.Running || st.StopReason != "disabled" {
		t.Fatalf("%+v", st)
	}
	// The freed port may already belong to a server of another test package running in
	// parallel, so a successful dial alone proves nothing: this server must not answer.
	if c, err := net.DialTimeout("tcp", addr, time.Second); err == nil {
		c.Close()
		if resp, err := ts.client.Do(ts.req("POST", "/mcp", pingBody, nil)); err == nil {
			resp.Body.Close()
			if resp.StatusCode == 200 {
				t.Fatal("still serving after Stop")
			}
		}
	}
	ts.mu.Lock()
	n := len(ts.status)
	ts.mu.Unlock()
	if n != 2 { // Start + one Stop
		t.Fatalf("OnStatus calls %d", n)
	}
}

func TestRestartWithNewToken(t *testing.T) {
	ts := startServer(t, nil)
	ts.s.Stop("rotate")
	newToken := strings.Repeat("n", 43)
	port, err := ts.s.Start(0, newToken, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	ts.port = port
	if c := ts.ping(nil); c != 401 {
		t.Fatalf("old token → %d", c)
	}
	if c := ts.ping(func(r *http.Request) { r.Header.Set("Authorization", "Bearer "+newToken) }); c != 200 {
		t.Fatalf("new token → %d", c)
	}
}

func TestTokenNeverLogged(t *testing.T) {
	var buf bytes.Buffer
	log.SetOutput(&buf)
	defer log.SetOutput(os.Stderr)
	tools := &blockingTools{panicky: true}
	ts := startServer(t, tools)
	ts.ping(nil)
	ts.ping(bad)
	ts.ping(func(r *http.Request) { r.Host = "evil.example" })
	if c := ts.code("POST", "/mcp", callBody, nil); c != 500 { // a panicking tool is a plain 500
		t.Fatalf("panic → %d", c)
	}
	ts.s.Stop("x")
	if strings.Contains(buf.String(), testToken) || buf.Len() != 0 {
		t.Fatalf("log output: %q", buf.String())
	}
	// The server keeps only a digest: no string field besides the stop reason.
	st := reflect.TypeFor[Server]()
	for i := range st.NumField() {
		if f := st.Field(i); f.Type.Kind() == reflect.String && f.Name != "stopReason" {
			t.Fatalf("string field %s could hold the token", f.Name)
		}
	}
}

func TestConstantTimeTokenCompare(t *testing.T) {
	f, err := parser.ParseFile(token.NewFileSet(), "server.go", nil, 0)
	if err != nil {
		t.Fatal(err)
	}
	var fn *ast.FuncDecl
	for _, d := range f.Decls {
		if fd, ok := d.(*ast.FuncDecl); ok && fd.Name.Name == "authorized" {
			fn = fd
		}
	}
	if fn == nil {
		t.Fatal("authorized not found")
	}
	ct := false
	ast.Inspect(fn, func(n ast.Node) bool {
		switch x := n.(type) {
		case *ast.SelectorExpr:
			if id, ok := x.X.(*ast.Ident); ok && id.Name == "subtle" && x.Sel.Name == "ConstantTimeCompare" {
				ct = true
			}
		case *ast.BinaryExpr:
			// Only comparisons with the literal 1 (len check, ConstantTimeCompare result) are allowed.
			if x.Op == token.EQL || x.Op == token.NEQ {
				if lit, ok := x.Y.(*ast.BasicLit); !ok || lit.Value != "1" {
					t.Errorf("non-constant-time comparison in authorized at %v", x.Pos())
				}
			}
		case *ast.CallExpr:
			if sel, ok := x.Fun.(*ast.SelectorExpr); ok && (sel.Sel.Name == "Equal" || sel.Sel.Name == "EqualFold" || sel.Sel.Name == "Compare") {
				t.Errorf("non-constant-time %s in authorized", sel.Sel.Name)
			}
		}
		return true
	})
	if !ct {
		t.Fatal("authorized must use subtle.ConstantTimeCompare")
	}
}

func TestNewTokenIs256Bit(t *testing.T) {
	a, err := NewToken()
	if err != nil {
		t.Fatal(err)
	}
	b, _ := NewToken()
	raw, err := base64.RawURLEncoding.DecodeString(a)
	if err != nil || len(raw) != 32 || a == b {
		t.Fatalf("%q %q %v", a, b, err)
	}
}

func TestUnsupportedProtocolHeader(t *testing.T) {
	ts := startServer(t, nil)
	for _, v := range [][]string{{"2024-01-01"}, {""}, {"2025-06-18", "2024-01-01"}} {
		if c := ts.ping(func(r *http.Request) { r.Header["Mcp-Protocol-Version"] = v }); c != 400 {
			t.Errorf("%v → %d", v, c)
		}
	}
}

func TestGetAndDeleteAre405(t *testing.T) {
	ts := startServer(t, nil)
	for _, m := range []string{"GET", "DELETE", "PUT", "PATCH", "HEAD"} {
		resp, _ := ts.do(ts.req(m, "/mcp", "", nil))
		if resp.StatusCode != 405 || resp.Header.Get("Allow") != "POST" {
			t.Errorf("%s → %d", m, resp.StatusCode)
		}
	}
}

func TestStoppedServerRefusesInFlightRun(t *testing.T) {
	// A handler from a previous run must not serve after Stop, even if a request slipped in.
	ts := startServer(t, nil)
	ts.s.mu.Lock()
	old := ts.s.cur
	ts.s.mu.Unlock()
	ts.s.Stop("x")
	rec := httptest.NewRecorder()
	r := httptest.NewRequest("POST", ts.url("/mcp"), strings.NewReader(pingBody))
	r.Header.Set("Authorization", "Bearer "+testToken)
	r.Header.Set("Content-Type", "application/json")
	ts.s.handle(old, rec, r)
	if rec.Code != 503 {
		t.Fatalf("%d", rec.Code)
	}
}

// rawRequest sends one HTTP/1.1 request on c and returns the status line.
func rawRequest(t *testing.T, c net.Conn, r *bufio.Reader, req string) string {
	t.Helper()
	_ = c.SetDeadline(time.Now().Add(3 * time.Second))
	if _, err := io.WriteString(c, req); err != nil {
		return ""
	}
	resp, err := http.ReadResponse(r, nil)
	if err != nil {
		return ""
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()
	return resp.Status
}

func connClosed(c net.Conn, r *bufio.Reader) bool {
	_ = c.SetReadDeadline(time.Now().Add(2 * time.Second))
	_, err := r.ReadByte()
	return err == io.EOF
}

// A refused request closes its connection, so keep-alive connections cannot hold every slot.
func TestRefusedConnectionsAreClosed(t *testing.T) {
	ts := startServer(t, nil)
	addr := "127.0.0.1:" + strconv.Itoa(ts.port)
	for i := range 8 {
		c, err := net.Dial("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		defer c.Close()
		r := bufio.NewReader(c)
		if st := rawRequest(t, c, r, "GET /mcp HTTP/1.1\r\nHost: "+addr+"\r\n\r\n"); !strings.HasPrefix(st, "405") {
			t.Fatalf("conn %d: %q", i, st)
		}
		if !connClosed(c, r) {
			t.Fatalf("conn %d kept open after a 405", i)
		}
	}
	start := time.Now()
	if c := ts.ping(nil); c != 200 || time.Since(start) > 2*time.Second {
		t.Fatalf("legit client starved: %d after %v", c, time.Since(start))
	}
	if st := ts.s.Status(); st.AuthFailures != 0 || !st.Running {
		t.Fatalf("%+v", st)
	}
}

func TestRequestsPerConnectionAreCapped(t *testing.T) {
	ts := startServer(t, nil)
	addr := "127.0.0.1:" + strconv.Itoa(ts.port)
	c, err := net.Dial("tcp", addr)
	if err != nil {
		t.Fatal(err)
	}
	defer c.Close()
	r := bufio.NewReader(c)
	req := "POST /mcp HTTP/1.1\r\nHost: " + addr + "\r\nAuthorization: Bearer " + testToken +
		"\r\nContent-Type: application/json\r\nContent-Length: " + strconv.Itoa(len(pingBody)) + "\r\n\r\n" + pingBody
	for i := range maxRequestsPerConn {
		ts.clock.Add(time.Second) // keep the rate limit out of the way
		if st := rawRequest(t, c, r, req); !strings.HasPrefix(st, "200") {
			t.Fatalf("request %d: %q", i+1, st)
		}
	}
	if !connClosed(c, r) {
		t.Fatal("connection kept open past the per-connection cap")
	}
}

// Floods of pre-auth refusals abort connections without an answer but never count as auth
// failures and never lock out the real client.
func TestPreAuthAbuseLimiter(t *testing.T) {
	ts := startServer(t, nil)
	addr := "127.0.0.1:" + strconv.Itoa(ts.port)
	aborted := 0
	for range abuseBurst + 10 {
		c, err := net.Dial("tcp", addr)
		if err != nil {
			t.Fatal(err)
		}
		if rawRequest(t, c, bufio.NewReader(c), "GET /nope HTTP/1.1\r\nHost: "+addr+"\r\n\r\n") == "" {
			aborted++
		}
		c.Close()
	}
	if aborted < 10 {
		t.Fatalf("only %d aborted", aborted)
	}
	if c := ts.ping(nil); c != 200 {
		t.Fatalf("real client locked out: %d", c)
	}
	if st := ts.s.Status(); st.AuthFailures != 0 || !st.Running {
		t.Fatalf("%+v", st)
	}
}

func TestSecretsZeroedOnStop(t *testing.T) {
	ts := startServer(t, nil)
	ts.s.Stop("test")
	ts.s.mu.Lock()
	defer ts.s.mu.Unlock()
	if ts.s.authHash != ([32]byte{}) || ts.s.identityKey != ([32]byte{}) {
		t.Fatal("token digest or identity key kept after Stop")
	}
}

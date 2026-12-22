package mcp

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"math"
	"mime"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// Host is the only address the server binds. It is not configurable on purpose.
const Host = "127.0.0.1"

// MaxBody caps one request body.
const MaxBody = 256 << 10

const (
	maxConns        = 8
	maxInFlight     = 4
	lockoutFailures = 5 // this many bad tokens within lockoutWindow → every request 429 for lockoutWindow
	lockoutWindow   = time.Minute
	stopFailures    = 20 // bad tokens since Start → Stop("auth-failures")
	ratePerSecond   = 1.0
	rateBurst       = 20
	idleCheckEvery  = 30 * time.Second
	minTokenLen     = 32

	readHeaderTimeout = 2 * time.Second
	readTimeout       = 10 * time.Second
	writeTimeout      = 120 * time.Second // a write waits for a confirmation dialog of up to 60 s
	idleConnTimeout   = 5 * time.Second
	// maxRequestsPerConn: a connection is closed after this many requests.
	maxRequestsPerConn = 100
	// abuseBurst: pre-auth refusals (404, 403, 400, 405) beyond this (refilled like the rate
	// limit) abort the connection without an answer. They never count as auth failures, so they
	// cannot stop the server or lock out the real client.
	abuseBurst     = rateBurst
	maxHeaderBytes = 16 << 10
)

type Options struct {
	Version  string           // reported as serverInfo.version
	Now      func() time.Time // nil = time.Now; tests inject a clock
	OnStatus func(Status)     // called after Start and Stop, never with the lock held
}

type Status struct {
	Running      bool   `json:"running"`
	Port         int    `json:"port"`
	Connections  int    `json:"connections"`
	StopReason   string `json:"stopReason"`
	AuthFailures int    `json:"authFailures"`
}

// lifetime is one Start…Stop lifetime.
type lifetime struct {
	srv   *http.Server
	port  int
	conns int
	done  chan struct{}
	final Status // set by markStopped
}

type Server struct {
	tools    ToolCaller
	opts     Options
	inFlight chan struct{}

	mu           sync.Mutex
	cur          *lifetime
	running      bool
	stopReason   string
	authHash     [sha256.Size]byte // sha256("Bearer " + token); the token itself is not kept
	identityKey  [sha256.Size]byte // IdentityKey(token), for /mcp/identity
	idle         time.Duration
	lastActive   time.Time
	recentFails  []time.Time
	totalFails   int
	lockedUntil  time.Time
	rate         bucket // authenticated requests
	identityRate bucket // /mcp/identity: unauthenticated, so it must not drain the client's quota
	abuse        bucket // pre-auth refusals
}

func NewServer(tools ToolCaller, opts Options) *Server {
	if opts.Now == nil {
		opts.Now = time.Now
	}
	return &Server{tools: tools, opts: opts, inFlight: make(chan struct{}, maxInFlight)}
}

// NewToken returns 256 random bits, base64url without padding.
func NewToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", errors.New("mcp: no randomness for a token")
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

// Start listens on 127.0.0.1:port (0 = random) and returns the bound port.
func (s *Server) Start(port int, token string, idle time.Duration) (int, error) {
	if port != 0 && (port < 1024 || port > 65535) {
		return 0, errors.New("mcp: port must be 0 or 1024-65535")
	}
	if len(token) < minTokenLen {
		return 0, errors.New("mcp: token too short")
	}
	if idle <= 0 {
		return 0, errors.New("mcp: idle timeout required")
	}
	s.mu.Lock()
	if s.running {
		s.mu.Unlock()
		return 0, errors.New("mcp: already running")
	}
	s.mu.Unlock()

	ln, err := net.Listen("tcp", net.JoinHostPort(Host, strconv.Itoa(port)))
	if err != nil {
		return 0, errors.New("mcp: could not listen on the port")
	}
	addr, ok := ln.Addr().(*net.TCPAddr)
	if !ok || !addr.IP.Equal(net.IPv4(127, 0, 0, 1)) {
		_ = ln.Close()
		return 0, errors.New("mcp: not a loopback address")
	}

	rn := &lifetime{port: addr.Port, done: make(chan struct{})}
	rn.srv = &http.Server{
		Handler:           http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { s.handle(rn, w, r) }),
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleConnTimeout,
		MaxHeaderBytes:    maxHeaderBytes,
		ErrorLog:          log.New(io.Discard, "", 0), // the package logs nothing
		// "OPTIONS *" would otherwise be answered by net/http itself, past every check.
		DisableGeneralOptionsHandler: true,
		ConnContext: func(ctx context.Context, _ net.Conn) context.Context {
			return context.WithValue(ctx, connRequestsKey{}, new(atomic.Int32))
		},
		ConnState: func(_ net.Conn, st http.ConnState) {
			s.mu.Lock()
			defer s.mu.Unlock()
			switch st {
			case http.StateNew:
				rn.conns++
			case http.StateClosed, http.StateHijacked:
				rn.conns--
			}
		},
	}

	s.mu.Lock()
	if s.running { // lost a race with another Start
		s.mu.Unlock()
		_ = ln.Close()
		return 0, errors.New("mcp: already running")
	}
	now := s.opts.Now()
	s.cur, s.running, s.stopReason = rn, true, ""
	s.authHash = sha256.Sum256([]byte("Bearer " + token))
	s.identityKey = IdentityKey(token)
	s.idle, s.lastActive = idle, now
	s.recentFails, s.totalFails, s.lockedUntil = nil, 0, time.Time{}
	s.rate, s.identityRate, s.abuse = bucket{rateBurst, now}, bucket{rateBurst, now}, bucket{abuseBurst, now}
	started := s.statusLocked()
	s.mu.Unlock()

	// OnStatus(running) is delivered before any request can be served, so it can never arrive
	// after the stopped status of this lifetime.
	s.publish(started)
	go func() { _ = rn.srv.Serve(newLimitListener(ln, maxConns)) }()
	go func() {
		t := time.NewTicker(idleCheckEvery)
		defer t.Stop()
		for {
			select {
			case <-rn.done:
				return
			case <-t.C:
				s.checkIdle()
			}
		}
	}()
	return rn.port, nil
}

// Stop is idempotent. It closes the listener and every connection, and returns only after
// OnStatus has been called with the stopped status.
func (s *Server) Stop(reason string) {
	if rn := s.markStopped(reason); rn != nil {
		s.closeLifetime(rn)
		s.publish(rn.final)
	}
}

// markStopped flips the state under the lock and returns the lifetime to tear down (nil if already
// stopped). The lifetime carries the stopped status as it was at that moment.
func (s *Server) markStopped(reason string) *lifetime {
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.running {
		return nil
	}
	s.running, s.stopReason = false, reason
	s.authHash = [sha256.Size]byte{}
	s.identityKey = [sha256.Size]byte{}
	s.cur.final = s.statusLocked()
	return s.cur
}

func (s *Server) closeLifetime(rn *lifetime) {
	close(rn.done)
	_ = rn.srv.Close()
}

func (s *Server) Status() Status {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.statusLocked()
}

func (s *Server) statusLocked() Status {
	st := Status{Running: s.running, StopReason: s.stopReason, AuthFailures: s.totalFails}
	if s.cur != nil {
		st.Port, st.Connections = s.cur.port, s.cur.conns
	}
	return st
}

// publish hands a snapshot to OnStatus; never called with the lock held. Snapshots, not a fresh
// Status(), so a stop is always reported as a stop even if a new Start follows quickly.
func (s *Server) publish(st Status) {
	if s.opts.OnStatus != nil {
		s.opts.OnStatus(st)
	}
}

func (s *Server) checkIdle() {
	s.mu.Lock()
	expired := s.running && s.opts.Now().Sub(s.lastActive) > s.idle
	s.mu.Unlock()
	if expired {
		s.Stop("idle")
	}
}

type connRequestsKey struct{}

// writeError answers a refusal and closes the connection, so a refused client cannot keep a
// connection slot with keep-alive.
func writeError(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Connection", "close")
	w.WriteHeader(code)
	_, _ = w.Write([]byte(`{"error":"` + msg + `"}`))
}

// refuse is writeError for refusals before the token check. Past the abuse limit the connection
// is aborted without an answer.
func (s *Server) refuse(w http.ResponseWriter, code int, msg string) {
	if !s.takeRateToken(&s.abuse, s.opts.Now()) {
		panic(http.ErrAbortHandler)
	}
	writeError(w, code, msg)
}

func retryAfter(d time.Duration) string {
	return strconv.Itoa(int(math.Max(1, math.Ceil(d.Seconds()))))
}

func (s *Server) handle(rn *lifetime, w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Type", "application/json")
	h.Set("Cache-Control", "no-store")
	h.Set("X-Content-Type-Options", "nosniff")
	defer func() {
		if v := recover(); v != nil {
			if v == http.ErrAbortHandler {
				panic(v) // abort the connection without an answer
			}
			writeError(w, http.StatusInternalServerError, "internal error")
		}
	}()
	if n, ok := r.Context().Value(connRequestsKey{}).(*atomic.Int32); ok && n.Add(1) >= maxRequestsPerConn {
		h.Set("Connection", "close")
	}

	s.mu.Lock()
	live := s.running && s.cur == rn
	s.mu.Unlock()
	if !live {
		writeError(w, http.StatusServiceUnavailable, "stopped")
		return
	}
	identity := r.URL.Path == IdentityPath
	if (r.URL.Path != "/mcp" && !identity) || r.URL.RawPath != "" {
		s.refuse(w, http.StatusNotFound, "not found")
		return
	}
	port := strconv.Itoa(rn.port)
	// Only the literal address: localhost may resolve to [::1], which another user can hold.
	if r.Host != Host+":"+port {
		s.refuse(w, http.StatusForbidden, "forbidden host")
		return
	}
	// MCP clients never send these; browsers always do. Presence alone is enough, even "null".
	for _, name := range []string{"Origin", "Sec-Fetch-Site", "Sec-Fetch-Mode"} {
		if _, has := r.Header[name]; has {
			s.refuse(w, http.StatusForbidden, "browser requests are not allowed")
			return
		}
	}
	if r.URL.RawQuery != "" || r.URL.ForceQuery {
		s.refuse(w, http.StatusBadRequest, "query strings are not allowed")
		return
	}
	if r.Method != http.MethodPost {
		h.Set("Allow", http.MethodPost)
		s.refuse(w, http.StatusMethodNotAllowed, "method not allowed")
		return
	}

	now := s.opts.Now()
	s.mu.Lock()
	locked := now.Before(s.lockedUntil)
	wait := s.lockedUntil.Sub(now)
	s.mu.Unlock()
	if locked {
		h.Set("Retry-After", retryAfter(wait))
		writeError(w, http.StatusTooManyRequests, "too many failed attempts")
		return
	}
	if identity {
		s.identity(w, r, rn.port, now)
		return
	}

	if !s.authorized(r) {
		stopping := s.authFailed(now)
		if stopping != nil {
			s.publish(stopping.final)
		}
		h.Set("WWW-Authenticate", "Bearer")
		writeError(w, http.StatusUnauthorized, "unauthorized")
		if stopping != nil {
			// The stopped status was published before this 401 was written, then the listener
			// closes: whoever got the response can rely on OnStatus having run.
			_ = http.NewResponseController(w).Flush()
			s.closeLifetime(stopping)
		}
		return
	}

	if !s.takeRateToken(&s.rate, now) {
		h.Set("Retry-After", "1")
		writeError(w, http.StatusTooManyRequests, "rate limited")
		return
	}
	if !jsonContentType(r.Header.Values("Content-Type")) {
		writeError(w, http.StatusUnsupportedMediaType, "content type must be application/json")
		return
	}
	if v, has := r.Header["Mcp-Protocol-Version"]; has && (len(v) != 1 || negotiate(v[0]) != v[0]) {
		writeError(w, http.StatusBadRequest, "unsupported protocol version")
		return
	}
	if r.ContentLength > MaxBody {
		writeError(w, http.StatusRequestEntityTooLarge, "body too large")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, MaxBody))
	if err != nil {
		var tooBig *http.MaxBytesError
		if errors.As(err, &tooBig) {
			writeError(w, http.StatusRequestEntityTooLarge, "body too large")
		} else {
			writeError(w, http.StatusBadRequest, "could not read body")
		}
		return
	}
	select {
	case s.inFlight <- struct{}{}:
		defer func() { <-s.inFlight }()
	default:
		h.Set("Retry-After", "1")
		writeError(w, http.StatusServiceUnavailable, "busy")
		return
	}

	resp := dispatch(r.Context(), body, s.tools, s.opts.Version)
	s.mu.Lock()
	s.lastActive = s.opts.Now()
	s.mu.Unlock()
	if resp == nil {
		h.Del("Content-Type")
		w.WriteHeader(http.StatusAccepted)
		return
	}
	out, err := json.Marshal(resp)
	if err != nil {
		writeError(w, http.StatusInternalServerError, "internal error")
		return
	}
	_, _ = w.Write(out)
}

// authorized compares SHA-256 digests in constant time: equal length, no early exit.
func (s *Server) authorized(r *http.Request) bool {
	vals := r.Header.Values("Authorization")
	if len(vals) != 1 {
		return false
	}
	got := sha256.Sum256([]byte(vals[0]))
	s.mu.Lock()
	want := s.authHash
	s.mu.Unlock()
	return subtle.ConstantTimeCompare(got[:], want[:]) == 1
}

// authFailed records a bad token; it returns the lifetime to tear down once the stop threshold is hit.
func (s *Server) authFailed(now time.Time) *lifetime {
	s.mu.Lock()
	s.totalFails++
	kept := s.recentFails[:0]
	for _, t := range s.recentFails {
		if now.Sub(t) < lockoutWindow {
			kept = append(kept, t)
		}
	}
	s.recentFails = append(kept, now)
	if len(s.recentFails) >= lockoutFailures {
		s.lockedUntil = now.Add(lockoutWindow)
		s.recentFails = nil
	}
	stop := s.totalFails >= stopFailures
	s.mu.Unlock()
	if stop {
		return s.markStopped("auth-failures")
	}
	return nil
}

type bucket struct {
	tokens  float64
	updated time.Time
}

// takeRateToken is a token bucket: 60 per minute, burst 20.
func (s *Server) takeRateToken(b *bucket, now time.Time) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if elapsed := now.Sub(b.updated).Seconds(); elapsed > 0 {
		b.tokens = math.Min(rateBurst, b.tokens+elapsed*ratePerSecond)
	}
	b.updated = now
	if b.tokens < 1 {
		return false
	}
	b.tokens--
	return true
}

// jsonContentType: exactly one header, application/json, optional charset=utf-8 and nothing else.
func jsonContentType(vals []string) bool {
	if len(vals) != 1 {
		return false
	}
	mt, params, err := mime.ParseMediaType(vals[0])
	if err != nil || mt != "application/json" {
		return false
	}
	for k, v := range params {
		if k != "charset" || !strings.EqualFold(v, "utf-8") {
			return false
		}
	}
	return true
}

// limitListener accepts at most n connections at once; the rest wait in the kernel backlog.
type limitListener struct {
	net.Listener
	sem       chan struct{}
	done      chan struct{}
	closeOnce sync.Once
}

func newLimitListener(l net.Listener, n int) *limitListener {
	return &limitListener{Listener: l, sem: make(chan struct{}, n), done: make(chan struct{})}
}

func (l *limitListener) Accept() (net.Conn, error) {
	select {
	case l.sem <- struct{}{}:
	case <-l.done:
		return nil, net.ErrClosed
	}
	c, err := l.Listener.Accept()
	if err != nil {
		<-l.sem
		return nil, err
	}
	return &limitConn{Conn: c, release: func() { <-l.sem }}, nil
}

func (l *limitListener) Close() error {
	l.closeOnce.Do(func() { close(l.done) })
	return l.Listener.Close()
}

type limitConn struct {
	net.Conn
	once    sync.Once
	release func()
}

func (c *limitConn) Close() error {
	err := c.Conn.Close()
	c.once.Do(c.release)
	return err
}

// IdentityPath lets a client check, before it sends the bearer token, that the server on the
// port knows the token: another program may have taken a released port. It needs no
// credentials, so it never counts toward the auth lockout or the 20-failure stop, never moves the
// idle timer, and tells nothing beyond the proof. It does count toward the rate limit.
// Residual risk: clients that talk HTTP directly (e.g. Claude Code --transport http) skip this
// check and send the bearer to whatever listens on the port; and a local process of the same
// user can read the token from the client's config anyway. The --mcp-stdio shim checks.
const IdentityPath = "/mcp/identity"

const (
	identityKeyLabel   = "storeos-mcp-identity-key-v1"
	identityMsgLabel   = "storeos-mcp-identity-v1\n"
	minNonce, maxNonce = 16, 64
	maxIdentityBody    = 1 << 10
)

// IdentityKey derives the proof key from the token; the raw token is never the HMAC key.
func IdentityKey(token string) [sha256.Size]byte {
	m := hmac.New(sha256.New, []byte(token))
	m.Write([]byte(identityKeyLabel))
	var k [sha256.Size]byte
	copy(k[:], m.Sum(nil))
	return k
}

// IdentityProof is HMAC-SHA256(IdentityKey(token), label || port || "\n" || nonce). The port is
// the one the server is bound to (never taken from the request) and the one the client dialled,
// so a proof relayed from another port does not verify.
func IdentityProof(key [sha256.Size]byte, port int, nonce []byte) []byte {
	m := hmac.New(sha256.New, key[:])
	m.Write([]byte(identityMsgLabel))
	m.Write([]byte(strconv.Itoa(port) + "\n"))
	m.Write(nonce)
	return m.Sum(nil)
}

// DecodeNonce accepts base64url (no padding) of 16..64 bytes.
func DecodeNonce(s string) ([]byte, bool) {
	if len(s) > base64.RawURLEncoding.EncodedLen(maxNonce) {
		return nil, false
	}
	b, err := base64.RawURLEncoding.Strict().DecodeString(s)
	if err != nil || len(b) < minNonce || len(b) > maxNonce {
		return nil, false
	}
	return b, true
}

type identityMessage struct {
	Nonce string `json:"nonce,omitempty"`
	Proof string `json:"proof,omitempty"`
}

func (s *Server) identity(w http.ResponseWriter, r *http.Request, port int, now time.Time) {
	if !s.takeRateToken(&s.identityRate, now) {
		w.Header().Set("Retry-After", "1")
		writeError(w, http.StatusTooManyRequests, "rate limited")
		return
	}
	if !jsonContentType(r.Header.Values("Content-Type")) {
		writeError(w, http.StatusUnsupportedMediaType, "content type must be application/json")
		return
	}
	body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxIdentityBody))
	if err != nil {
		writeError(w, http.StatusRequestEntityTooLarge, "body too large")
		return
	}
	var req struct {
		Nonce string `json:"nonce"`
	}
	dec := json.NewDecoder(bytes.NewReader(body))
	dec.DisallowUnknownFields()
	nonce, ok := []byte(nil), false
	if dec.Decode(&req) == nil && !dec.More() {
		nonce, ok = DecodeNonce(req.Nonce)
	}
	if !ok {
		writeError(w, http.StatusBadRequest, "bad nonce")
		return
	}
	s.mu.Lock()
	key := s.identityKey
	s.mu.Unlock()
	out, _ := json.Marshal(identityMessage{Proof: base64.RawURLEncoding.EncodeToString(IdentityProof(key, port, nonce))})
	_, _ = w.Write(out)
}

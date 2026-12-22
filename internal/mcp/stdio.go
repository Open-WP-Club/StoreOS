package mcp

import (
	"bufio"
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"sync"
	"time"
)

const (
	stdioTimeout     = 130 * time.Second // a write may wait up to 60 s for the user
	maxStdioResponse = MaxRelayResponse + 64<<10
	codeInternal     = -32603
)

var (
	errStdioEndpoint = errors.New("STOREOS_MCP_URL must be http://127.0.0.1:<port>/mcp")
	// errNotStoreOS: something answered on the port but could not prove it knows the token
	// (another program on a released port, or an old token). The token was not sent.
	errNotStoreOS  = errors.New("the program on the MCP port is not StoreOS with this token (wrong token, or another program took the port); nothing was sent")
	errUnreachable = errors.New("unreachable")
)

// stdioEndpoint accepts only http://127.0.0.1:<port>/mcp: the token goes nowhere else.
func stdioEndpoint(raw string) (string, error) {
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "http" || u.User != nil || u.Path != "/mcp" || u.RawPath != "" ||
		u.RawQuery != "" || u.ForceQuery || u.Fragment != "" || u.Opaque != "" || u.Hostname() != Host {
		return "", errStdioEndpoint
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil || port < 1 || port > 65535 || strconv.Itoa(port) != u.Port() {
		return "", errStdioEndpoint
	}
	return "http://" + Host + ":" + u.Port() + "/mcp", nil
}

// readLine reads one line up to MaxBody bytes. A longer line is read to its end and dropped
// (tooLong), so the next line still works.
func readLine(r *bufio.Reader) (line []byte, tooLong bool, err error) {
	for {
		part, err := r.ReadSlice('\n')
		if !tooLong {
			if len(line)+len(part) > MaxBody+2 { // +2: "\r\n"
				tooLong, line = true, nil
			} else {
				line = append(line, part...)
			}
		}
		if errors.Is(err, bufio.ErrBufferFull) {
			continue
		}
		return bytes.TrimRight(line, "\r\n"), tooLong, err
	}
}

func rpcError(id json.RawMessage, code int, msg string) []byte {
	if len(id) == 0 {
		id = json.RawMessage("null")
	}
	out, _ := json.Marshal(Response{JSONRPC: "2.0", ID: id, Error: &RPCError{Code: code, Message: msg}})
	return out
}

// RunStdio forwards newline-delimited JSON-RPC from in to the StoreOS MCP endpoint and writes
// each answer as one line to out. Errors never contain the token.
func RunStdio(ctx context.Context, in io.Reader, out io.Writer, endpoint, token string) error {
	target, err := stdioEndpoint(endpoint)
	if err != nil {
		return err
	}
	if len(token) < minTokenLen {
		return errors.New("STOREOS_MCP_TOKEN is missing or too short")
	}
	u, _ := url.Parse(target)
	port, _ := strconv.Atoi(u.Port())
	sh := &shim{target: target, addr: u.Host, port: port, token: token, key: IdentityKey(token)}
	reader := bufio.NewReaderSize(in, 64<<10)
	write := func(b []byte) error {
		_, err := out.Write(append(b, '\n'))
		return err
	}
	for {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		line, tooLong, rerr := readLine(reader)
		switch {
		case tooLong:
			if err := write(rpcError(nil, codeInvalidRequest, "request too large")); err != nil {
				return err
			}
		case len(bytes.TrimSpace(line)) > 0:
			reply, err := sh.forward(ctx, line)
			if err != nil {
				return err
			}
			if reply != nil {
				if err := write(reply); err != nil {
					return err
				}
			}
		}
		if rerr == io.EOF {
			return nil
		}
		if rerr != nil {
			return errors.New("could not read stdin")
		}
	}
}

type shim struct {
	target, addr, token string
	port                int
	key                 [32]byte
	notBefore           time.Time // after a 429/503 from the identity check
}

var errBusy = errors.New("busy")

// identityTimeout bounds the identity check (a var so tests can shorten it).
var identityTimeout = 3 * time.Second

// oneConn hands its connection to the transport once; any further dial fails. So the bearer only
// ever travels over the connection that passed the identity check.
type oneConn struct {
	mu sync.Mutex
	c  net.Conn
}

func (o *oneConn) dial(context.Context, string, string) (net.Conn, error) {
	o.mu.Lock()
	defer o.mu.Unlock()
	if o.c == nil {
		return nil, errUnreachable
	}
	c := o.c
	o.c = nil
	return c, nil
}

// shimTransport never uses a proxy from the environment and only dials through dial.
func shimTransport(dial func(context.Context, string, string) (net.Conn, error)) *http.Transport {
	return &http.Transport{
		Proxy:               nil,
		DialContext:         dial,
		MaxConnsPerHost:     1,
		MaxIdleConnsPerHost: 1,
	}
}

// verify asks the server to prove, over this client's single connection and with a fresh
// nonce, that it knows the token and is bound to the port we dialled.
func (sh *shim) verify(ctx context.Context, client *http.Client) error {
	nonce := make([]byte, 32)
	_, _ = rand.Read(nonce)
	body, _ := json.Marshal(identityMessage{Nonce: base64.RawURLEncoding.EncodeToString(nonce)})
	ictx, cancel := context.WithTimeout(ctx, identityTimeout) // a real server answers at once
	defer cancel()
	req, err := http.NewRequestWithContext(ictx, http.MethodPost, sh.target+"/identity", bytes.NewReader(body))
	if err != nil {
		return errUnreachable
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := client.Do(req)
	if err != nil {
		return errUnreachable
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, maxIdentityBody))
	if resp.StatusCode == http.StatusTooManyRequests || resp.StatusCode == http.StatusServiceUnavailable {
		wait, perr := strconv.Atoi(resp.Header.Get("Retry-After"))
		if perr != nil || wait < 1 {
			wait = 1
		}
		sh.notBefore = time.Now().Add(time.Duration(min(wait, 60)) * time.Second)
		return errBusy
	}
	var msg identityMessage
	if err != nil || resp.StatusCode != http.StatusOK || json.Unmarshal(raw, &msg) != nil {
		return errNotStoreOS
	}
	got, err := base64.RawURLEncoding.Strict().DecodeString(msg.Proof)
	if err != nil || !hmac.Equal(got, IdentityProof(sh.key, sh.port, nonce)) {
		return errNotStoreOS
	}
	return nil
}

// forward sends one message over a fresh connection: identity check first, then the message
// with the bearer on the same connection. A nil reply means nothing to write (a
// notification); an error ends the shim (the server could not prove itself).
// Residual risk: the window between the check and the request on one TCP connection; and HTTP
// clients that skip this shim send the bearer to whatever listens on the port.
func (sh *shim) forward(ctx context.Context, line []byte) ([]byte, error) {
	var head struct {
		ID json.RawMessage `json:"id"`
	}
	// A parsed message without an id is a notification: it never gets an answer.
	notification := json.Unmarshal(line, &head) == nil && head.ID == nil
	id := head.ID
	if !validID(id) {
		id = nil
	}
	fail := func(msg string) ([]byte, error) {
		if notification {
			return nil, nil
		}
		return rpcError(id, codeInternal, msg), nil
	}
	const unreachable = "StoreOS is not reachable; is AI access on?"
	if time.Now().Before(sh.notBefore) {
		return fail("StoreOS is busy; try again shortly")
	}
	conn, err := (&net.Dialer{Timeout: 5 * time.Second}).DialContext(ctx, "tcp", sh.addr)
	if err != nil {
		return fail(unreachable)
	}
	one := &oneConn{c: conn}
	tr := shimTransport(one.dial)
	defer func() {
		tr.CloseIdleConnections()
		one.mu.Lock()
		if one.c != nil {
			_ = one.c.Close()
		}
		one.mu.Unlock()
	}()
	client := &http.Client{
		Timeout:       stdioTimeout,
		Transport:     tr,
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	switch err := sh.verify(ctx, client); {
	case errors.Is(err, errBusy):
		return fail("StoreOS is busy; try again shortly")
	case errors.Is(err, errUnreachable):
		return fail(unreachable)
	case err != nil:
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, sh.target, bytes.NewReader(line))
	if err != nil {
		return fail(unreachable)
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+sh.token)
	resp, err := client.Do(req)
	if err != nil {
		return fail(unreachable)
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxStdioResponse+1))
	if err != nil || len(body) > maxStdioResponse {
		return fail("StoreOS answer could not be read")
	}
	switch {
	case resp.StatusCode == http.StatusAccepted:
		return nil, nil
	case resp.StatusCode != http.StatusOK:
		return fail("StoreOS refused the request (HTTP " + strconv.Itoa(resp.StatusCode) + ")")
	}
	var compact bytes.Buffer
	if json.Compact(&compact, body) != nil {
		return fail("StoreOS answer could not be read")
	}
	return compact.Bytes(), nil
}

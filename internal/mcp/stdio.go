package mcp

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

const (
	stdioTimeout     = 130 * time.Second // a write may wait up to 60 s for the user
	maxStdioResponse = MaxRelayResponse + 64<<10
	codeInternal     = -32603
)

var errStdioEndpoint = errors.New("STOREOS_MCP_URL must be http://127.0.0.1:<port>/mcp")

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
	client := &http.Client{
		Timeout:       stdioTimeout,
		Transport:     &http.Transport{Proxy: nil}, // never through a proxy from the environment
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}
	defer client.CloseIdleConnections()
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
			if reply := forward(ctx, client, target, token, line); reply != nil {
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

// forward posts one message. nil means nothing to write (a notification).
func forward(ctx context.Context, client *http.Client, target, token string, line []byte) []byte {
	var head struct {
		ID json.RawMessage `json:"id"`
	}
	// A parsed message without an id is a notification: it never gets an answer.
	notification := json.Unmarshal(line, &head) == nil && head.ID == nil
	id := head.ID
	if !validID(id) {
		id = nil
	}
	fail := func(msg string) []byte {
		if notification {
			return nil
		}
		return rpcError(id, codeInternal, msg)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, target, bytes.NewReader(line))
	if err != nil {
		return fail("StoreOS is not reachable")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	resp, err := client.Do(req)
	if err != nil {
		return fail("StoreOS is not reachable; is AI access on?")
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxStdioResponse+1))
	if err != nil || len(body) > maxStdioResponse {
		return fail("StoreOS answer could not be read")
	}
	switch {
	case resp.StatusCode == http.StatusAccepted:
		return nil
	case resp.StatusCode != http.StatusOK:
		return fail("StoreOS refused the request (HTTP " + strconv.Itoa(resp.StatusCode) + ")")
	}
	var compact bytes.Buffer
	if json.Compact(&compact, body) != nil {
		return fail("StoreOS answer could not be read")
	}
	return compact.Bytes()
}

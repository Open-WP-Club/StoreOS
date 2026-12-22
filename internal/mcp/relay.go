package mcp

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"sync"
)

// maxRelayPending bounds calls waiting for the renderer. The server's in-flight cap (4) is the
// real limit; this only stops a leak if a caller misbehaves.
const maxRelayPending = 16

var (
	errRelayBusy   = errors.New("relay busy")
	errRelayFailed = errors.New("renderer reported an error")
)

type relayReply struct {
	ok   bool
	data string
}

// EventRelay sends requests to the renderer through emit and waits for Respond with the same id.
// The renderer can only answer ids Go issued, once each; it cannot start an operation.
type EventRelay struct {
	emit    func(RelayRequest)
	mu      sync.Mutex
	pending map[string]chan relayReply
}

func NewEventRelay(emit func(RelayRequest)) *EventRelay {
	return &EventRelay{emit: emit, pending: map[string]chan relayReply{}}
}

func newRelayID() string {
	b := make([]byte, 16)
	_, _ = rand.Read(b) // never fails
	return hex.EncodeToString(b)
}

// Call emits req with a fresh random id and waits for its answer or the end of ctx.
func (r *EventRelay) Call(ctx context.Context, req RelayRequest) (json.RawMessage, error) {
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	id := newRelayID()
	ch := make(chan relayReply, 1)
	r.mu.Lock()
	if len(r.pending) >= maxRelayPending {
		r.mu.Unlock()
		return nil, errRelayBusy
	}
	r.pending[id] = ch
	r.mu.Unlock()
	defer func() {
		r.mu.Lock()
		delete(r.pending, id)
		r.mu.Unlock()
	}()

	req.ID = id
	r.emit(req)
	select {
	case rep := <-ch:
		if !rep.ok {
			return nil, errRelayFailed
		}
		return json.RawMessage(rep.data), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// Respond delivers the renderer's answer. It returns false for a malformed, unknown or already
// answered id, and for an oversized or non-JSON success (that call then fails at once).
// errMsg is never passed on: the client only ever sees fixed messages.
func (r *EventRelay) Respond(id string, ok bool, data string, errMsg string) bool {
	_ = errMsg
	if len(id) != 32 {
		return false
	}
	if _, err := hex.DecodeString(id); err != nil {
		return false
	}
	valid := !ok || (len(data) <= MaxRelayResponse && json.Valid([]byte(data)))
	r.mu.Lock()
	ch := r.pending[id]
	delete(r.pending, id)
	r.mu.Unlock()
	if ch == nil {
		return false
	}
	if !valid {
		ch <- relayReply{ok: false}
		return false
	}
	if !ok {
		data = ""
	}
	ch <- relayReply{ok: ok, data: data}
	return true
}

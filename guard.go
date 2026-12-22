package main

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"sync"
	"time"
)

// The page may not use Wails' Browser.OpenURL: it opens http:, mailto: and custom schemes.
// External links go through allowedExternal in Go. Re-check on every Wails version bump
// against pkg/application/transport_http.go, whose request parsing this mirrors.
const (
	browserObject = 9
	// The page shows no native dialogs of its own; blocking them means it cannot fake one of
	// the MCP confirmations that only Go shows.
	dialogObject = 5
	// Same limits as Wails.
	maxRuntimeBody = 64 << 20
	maxChunks      = 1024
	chunkTTL       = 30 * time.Second
)

type upload struct {
	parts   map[int][]byte
	size    int
	started time.Time
}

// blockBrowserCalls is an asset server middleware. Chain others after it with
// application.ChainMiddleware(blockBrowserCalls, ...).
func blockBrowserCalls(next http.Handler) http.Handler {
	var mu sync.Mutex
	uploads := map[string]*upload{}

	// Wails accepts a body in chunks, which could split "object" out of sight. So chunks are
	// joined here and Wails only ever gets whole bodies. done is false until the last one.
	join := func(id string, r *http.Request, part []byte) (body []byte, done, ok bool) {
		index, err1 := strconv.Atoi(r.Header.Get("x-wails-chunk-index"))
		total, err2 := strconv.Atoi(r.Header.Get("x-wails-chunk-total"))
		if err1 != nil || err2 != nil || total <= 0 || total > maxChunks || index < 0 || index >= total {
			return nil, false, false
		}
		mu.Lock()
		defer mu.Unlock()
		for key, u := range uploads {
			if time.Since(u.started) > chunkTTL {
				delete(uploads, key)
			}
		}
		u := uploads[id]
		if u == nil {
			u = &upload{parts: map[int][]byte{}, started: time.Now()}
			uploads[id] = u
		}
		u.size += len(part) - len(u.parts[index])
		u.parts[index] = part
		if u.size > maxRuntimeBody {
			delete(uploads, id)
			return nil, false, false
		}
		for i := range total {
			if _, have := u.parts[i]; !have {
				return nil, false, true
			}
		}
		delete(uploads, id)
		for i := range total {
			body = append(body, u.parts[i]...)
		}
		return body, true, true
	}

	return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/wails/runtime" {
			next.ServeHTTP(rw, r)
			return
		}
		body, err := io.ReadAll(http.MaxBytesReader(rw, r.Body, maxRuntimeBody))
		if err != nil {
			http.Error(rw, "unreadable runtime request", http.StatusRequestEntityTooLarge)
			return
		}
		if id := r.Header.Get("x-wails-chunk-id"); id != "" {
			joined, done, ok := join(id, r, body)
			if !ok {
				http.Error(rw, "bad chunk", http.StatusUnprocessableEntity)
				return
			}
			if !done {
				return
			}
			body = joined
			r.Header.Del("x-wails-chunk-id")
		}

		// Decode exactly as Wails does: JSON body, or the query string when the body is empty.
		var call struct {
			Object *int `json:"object"`
		}
		if len(body) > 0 {
			_ = json.Unmarshal(body, &call) // Wails rejects what does not parse.
		} else if object, err := strconv.Atoi(r.URL.Query().Get("object")); err == nil {
			call.Object = &object
		}
		if call.Object != nil && (*call.Object == browserObject || *call.Object == dialogObject) {
			http.Error(rw, "this runtime call is disabled", http.StatusForbidden)
			return
		}

		r.Body = io.NopCloser(bytes.NewReader(body))
		r.ContentLength = int64(len(body))
		next.ServeHTTP(rw, r)
	})
}

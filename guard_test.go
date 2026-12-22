package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
)

func TestBlockBrowserCalls(t *testing.T) {
	var reached []string
	handler := blockBrowserCalls(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		if r.Header.Get("x-wails-chunk-id") != "" {
			t.Error("chunk headers reached Wails")
		}
		body, _ := io.ReadAll(r.Body)
		reached = append(reached, string(body))
	}))
	send := func(target, body string, header ...string) int {
		r := httptest.NewRequest(http.MethodPost, target, strings.NewReader(body))
		for i := 0; i < len(header); i += 2 {
			r.Header.Set(header[i], header[i+1])
		}
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		return w.Code
	}
	chunked := func(id string, parts ...string) (code int) {
		for i, part := range parts {
			code = send("/wails/runtime", part, "x-wails-chunk-id", id,
				"x-wails-chunk-index", strconv.Itoa(i), "x-wails-chunk-total", strconv.Itoa(len(parts)))
		}
		return code
	}

	for name, code := range map[string]int{
		"body":            send("/wails/runtime", `{"object":9,"method":0,"args":{"url":"mailto:a@b.c"}}`),
		"key case":        send("/wails/runtime", `{"object":0,"OBJECT":9,"method":0}`),
		"query":           send("/wails/runtime?object=9&method=0", ""),
		"chunked":         chunked("a", `{"obj`, `ect":9,"method":0}`),
		"dialog":          send("/wails/runtime", `{"object":5,"method":3,"args":{"Title":"Allow?"}}`),
		"dialog query":    send("/wails/runtime?object=5&method=3", ""),
		"chunked + query": send("/wails/runtime?object=9", "", "x-wails-chunk-id", "b", "x-wails-chunk-index", "0", "x-wails-chunk-total", "1"),
	} {
		if code != http.StatusForbidden {
			t.Errorf("%s: status %d, want 403", name, code)
		}
	}
	if len(reached) != 0 {
		t.Fatalf("browser calls reached Wails: %q", reached)
	}

	call := `{"object":0,"method":0,"args":{"n":9}}`
	send("/wails/runtime", call)
	send("/wails/runtime?object=0&method=0", "")
	chunked("c", call[:5], call[5:])
	send("/other", `{"object":9}`)
	want := []string{call, "", call, `{"object":9}`}
	if strings.Join(reached, "|") != strings.Join(want, "|") {
		t.Errorf("passed through %q, want %q", reached, want)
	}
}

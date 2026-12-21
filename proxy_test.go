package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func proxyCall(transport http.RoundTripper, method, target, body string, header ...string) *httptest.ResponseRecorder {
	next := http.HandlerFunc(func(rw http.ResponseWriter, _ *http.Request) { rw.WriteHeader(http.StatusTeapot) })
	r := httptest.NewRequest(method, proxyPath, strings.NewReader(body))
	if target != "" {
		r.Header.Set(targetHeader, target)
	}
	for i := 0; i < len(header); i += 2 {
		r.Header.Set(header[i], header[i+1])
	}
	w := httptest.NewRecorder()
	storeProxy(transport)(next).ServeHTTP(w, r)
	return w
}

func TestProxyForwards(t *testing.T) {
	const body = `{"name":"Ябълка щ ю я"}`
	var got *http.Request
	var gotBody string
	store := httptest.NewTLSServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		data, _ := io.ReadAll(r.Body)
		got, gotBody = r, string(data)
		rw.Header().Set("X-WP-Total", "7")
		rw.Header().Set("X-WP-TotalPages", "2")
		rw.Header().Set("Set-Cookie", "session=1")
		rw.Header().Set("Clear-Site-Data", `"*"`)
		rw.WriteHeader(http.StatusUnauthorized)
		_, _ = rw.Write([]byte(`{"message":"грешен ключ"}`))
	}))
	defer store.Close()

	w := proxyCall(store.Client().Transport, http.MethodPut, store.URL+"/wp-json/wc/v3/products/1?a=b%20c", body,
		"Authorization", "Basic abc", "Content-Type", "application/json", "Cookie", "app=1", "Origin", "wails://localhost")
	if got.Method != http.MethodPut || got.URL.RequestURI() != "/wp-json/wc/v3/products/1?a=b%20c" || gotBody != body {
		t.Errorf("request %s %s %q", got.Method, got.URL.RequestURI(), gotBody)
	}
	if got.Header.Get("Authorization") != "Basic abc" || got.Header.Get("Content-Type") != "application/json" {
		t.Errorf("headers lost: %v", got.Header)
	}
	for _, name := range []string{"Cookie", "Origin", targetHeader} {
		if got.Header.Get(name) != "" {
			t.Errorf("%s reached the store", name)
		}
	}
	if w.Code != http.StatusUnauthorized || w.Body.String() != `{"message":"грешен ключ"}` {
		t.Errorf("response %d %q", w.Code, w.Body)
	}
	if w.Header().Get("X-Wp-Total") != "7" || w.Header().Get("X-Wp-Totalpages") != "2" {
		t.Errorf("pagination headers lost: %v", w.Header())
	}
	if w.Header().Get("Set-Cookie") != "" || w.Header().Get("Clear-Site-Data") != "" {
		t.Errorf("store headers reached the app origin: %v", w.Header())
	}
}

func TestProxyRefusesTargets(t *testing.T) {
	reached := roundTrip(func(*http.Request) (*http.Response, error) {
		t.Error("refused target was requested")
		return nil, io.EOF
	})
	for _, target := range []string{
		"", "http://shop.test/", "http://192.168.1.1/", "http://127.0.0.2/", "http://localhost.evil.test/",
		"ftp://localhost/", "file:///etc/passwd", "https://user:pass@shop.test/", "https:///path", "//shop.test/", "/wp-json/",
	} {
		if w := proxyCall(reached, http.MethodGet, target, ""); w.Code != http.StatusBadRequest {
			t.Errorf("%q: status %d, want 400", target, w.Code)
		}
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestProxyRedirects(t *testing.T) {
	var auth, referer, body []string
	record := func(rw http.ResponseWriter, r *http.Request) {
		data, _ := io.ReadAll(r.Body)
		auth = append(auth, r.Header.Get("Authorization"))
		referer = append(referer, r.Header.Get("Referer"))
		body = append(body, string(data))
	}
	other := httptest.NewServer(http.HandlerFunc(record))
	defer other.Close()
	store := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
		switch r.URL.Path {
		case "/same":
			http.Redirect(rw, r, "/end", http.StatusTemporaryRedirect)
		case "/away":
			http.Redirect(rw, r, other.URL+"/end", http.StatusTemporaryRedirect)
		case "/insecure":
			http.Redirect(rw, r, "http://shop.test/end", http.StatusTemporaryRedirect)
		default:
			record(rw, r)
		}
	}))
	defer store.Close()

	for _, path := range []string{"/same", "/away"} {
		proxyCall(nil, http.MethodPost, store.URL+path+"?consumer_secret=x", "данни", "Authorization", "Basic abc")
	}
	if strings.Join(auth, "|") != "Basic abc|" || strings.Join(referer, "") != "" || strings.Join(body, "|") != "данни|данни" {
		t.Errorf("auth %q referer %q body %q", auth, referer, body)
	}
	refused(t, "remote http", proxyCall(nil, http.MethodGet, store.URL+"/insecure", ""), http.StatusTemporaryRedirect)
	auth = nil
	refused(t, "redirect: error", proxyCall(nil, http.MethodGet, store.URL+"/same", "", redirectHeader, "error"),
		http.StatusTemporaryRedirect)
	if len(auth) != 0 {
		t.Error("redirect followed despite redirect: error")
	}
}

// The page must see the 3xx itself, not a network error.
func refused(t *testing.T, name string, w *httptest.ResponseRecorder, status int) {
	t.Helper()
	if w.Code != status || w.Header().Get(errorHeader) != "" || w.Header().Get("Location") != "" {
		t.Errorf("%s: %d %v, want a bare %d", name, w.Code, w.Header(), status)
	}
}

func TestProxyKeepsWrites(t *testing.T) {
	for _, status := range []int{http.StatusMovedPermanently, http.StatusFound, http.StatusSeeOther} {
		for _, method := range []string{http.MethodPut, http.MethodPost, http.MethodDelete, http.MethodPatch} {
			store := httptest.NewServer(http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
				if r.URL.Path == "/end" {
					t.Errorf("%d %s: redirect followed as %s", status, method, r.Method)
					return
				}
				http.Redirect(rw, r, "/end", status)
			}))
			refused(t, method, proxyCall(nil, method, store.URL+"/write", "{}"), status)
			store.Close()
		}
	}
}

// answer fakes a store: a redirect to each Location in turn, then 200.
func answer(hops *int, locations ...string) roundTrip {
	return func(r *http.Request) (*http.Response, error) {
		response := &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: http.NoBody, Request: r}
		if *hops < len(locations) {
			response.StatusCode = http.StatusPermanentRedirect
			response.Header.Set("Location", locations[*hops])
		}
		*hops++
		return response, nil
	}
}

func TestProxyRedirectLimits(t *testing.T) {
	for _, location := range []string{
		"http://localhost:8080/", "http://127.0.0.1/", "https://127.0.0.2/", "https://[::1]/",
		"https://LOCALHOST./", "https://a.localhost/", "https://0.0.0.0/",
	} {
		hops := 0
		w := proxyCall(answer(&hops, location), http.MethodGet, "https://shop.test/", "")
		refused(t, location, w, http.StatusPermanentRedirect)
		if hops != 1 {
			t.Errorf("%s: %d requests", location, hops)
		}
	}
	loop := make([]string, 20)
	for i := range loop {
		loop[i] = "/again"
	}
	hops := 0
	refused(t, "loop", proxyCall(answer(&hops, loop...), http.MethodGet, "https://shop.test/", ""),
		http.StatusPermanentRedirect)
	if hops != 10 {
		t.Errorf("loop: %d requests", hops)
	}
}

type zeros struct{}

func (zeros) Read(p []byte) (int, error) { clear(p); return len(p), nil }

func TestProxyResponseSize(t *testing.T) {
	for size, want := range map[int64]int{2: http.StatusOK, maxResponseBody + 1: http.StatusBadGateway} {
		store := roundTrip(func(r *http.Request) (*http.Response, error) {
			body := io.NopCloser(io.LimitReader(zeros{}, size))
			return &http.Response{StatusCode: http.StatusOK, Header: http.Header{}, Body: body, Request: r}, nil
		})
		w := proxyCall(store, http.MethodGet, "https://shop.test/", "")
		if w.Code != want || (want == http.StatusOK && w.Header().Get("Content-Length") != "2") {
			t.Errorf("%d bytes: %d %v", size, w.Code, w.Header())
		}
	}
}

func TestProxyUnreachable(t *testing.T) {
	store := httptest.NewServer(http.NotFoundHandler())
	store.Close()
	w := proxyCall(nil, http.MethodGet, store.URL+"/?consumer_secret=cs_test", "")
	if w.Code != http.StatusBadGateway || w.Header().Get(errorHeader) != "network" || strings.Contains(w.Body.String(), "cs_test") {
		t.Errorf("%d %v %q", w.Code, w.Header(), w.Body)
	}
}

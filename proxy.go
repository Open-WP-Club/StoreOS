package main

import (
	"bytes"
	"context"
	"errors"
	"io"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// The page calls stores through this same-origin path: WordPress answers wails://localhost with
// an empty Access-Control-Allow-Origin. The store URL (which carries the API keys) travels in a
// header, so it is never part of an app URL that Wails might log, and a navigation or <img>
// cannot reach the proxy. Nothing here is logged, and upstream errors are not echoed back.
// Mirrored in src/platform/storeProxy.ts.
const (
	proxyPath    = "/__store"
	targetHeader = "X-Store-Target"
	errorHeader  = "X-Store-Proxy-Error" // "network" or "timeout": no answer from the store
	// fetch's redirect mode, which the page's own fetch can only apply to the proxy.
	redirectHeader = "X-Store-Redirect"
	// Far above a page of 100 orders or products.
	maxResponseBody = 64 << 20
)

// Allowlists: cookies, Origin and Referer must not cross between the app and a store.
var (
	proxyRequestHeaders  = []string{"Accept", "Accept-Language", "Authorization", "Content-Type", "User-Agent"}
	proxyResponseHeaders = []string{"Content-Type", "Link", "Retry-After", "X-Wp-Total", "X-Wp-Totalpages"}
)

// allowedStore matches the connect-src of the page's CSP.
func allowedStore(u *url.URL) bool {
	if u.User != nil || u.Hostname() == "" {
		return false
	}
	local := u.Hostname() == "localhost" || u.Hostname() == "127.0.0.1"
	return u.Scheme == "https" || (u.Scheme == "http" && local)
}

func loopback(u *url.URL) bool {
	host := strings.TrimSuffix(strings.ToLower(u.Hostname()), ".")
	ip := net.ParseIP(host)
	return host == "localhost" || strings.HasSuffix(host, ".localhost") ||
		(ip != nil && (ip.IsLoopback() || ip.IsUnspecified()))
}

// A refused redirect hands the 3xx to the page: the store did answer, so it must not look
// offline (the write would be queued and retried forever).
func checkRedirect(r *http.Request, via []*http.Request) error {
	switch {
	case len(via) >= 10, !allowedStore(r.URL),
		// On 301-303 Go turns a write into a bodyless GET, whose 200 would pass for success.
		r.Method != via[0].Method,
		loopback(r.URL) && !loopback(via[len(via)-1].URL):
		return http.ErrUseLastResponse
	}
	// Go keeps Authorization on subdomains and scheme changes, and sends the previous URL,
	// keys included, as Referer.
	if r.URL.Scheme != via[0].URL.Scheme || r.URL.Host != via[0].URL.Host {
		r.Header.Del("Authorization")
	}
	r.Header.Del("Referer")
	return nil
}

// storeProxy is an asset server middleware. A nil transport means http.DefaultTransport.
func storeProxy(transport http.RoundTripper) func(http.Handler) http.Handler {
	client := &http.Client{
		Transport:     transport, // No Jar: store cookies are never kept.
		Timeout:       time.Minute,
		CheckRedirect: checkRedirect,
	}
	noRedirect := *client
	noRedirect.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(rw http.ResponseWriter, r *http.Request) {
			if r.URL.Path != proxyPath {
				next.ServeHTTP(rw, r)
				return
			}
			rw.Header().Set("Cache-Control", "no-store") // every store request has the same URL
			target, err := url.Parse(r.Header.Get(targetHeader))
			if err != nil || !allowedStore(target) {
				http.Error(rw, "store URL not allowed", http.StatusBadRequest)
				return
			}
			body, err := io.ReadAll(http.MaxBytesReader(rw, r.Body, maxRuntimeBody))
			if err != nil {
				http.Error(rw, "unreadable request body", http.StatusRequestEntityTooLarge)
				return
			}
			// A bytes.Reader lets 307/308 redirects resend the body.
			out, err := http.NewRequestWithContext(r.Context(), r.Method, target.String(), bytes.NewReader(body))
			if err != nil {
				http.Error(rw, "bad request", http.StatusBadRequest)
				return
			}
			for _, name := range proxyRequestHeaders {
				if value := r.Header.Get(name); value != "" {
					out.Header.Set(name, value)
				}
			}
			sender := client
			if r.Header.Get(redirectHeader) == "error" {
				sender = &noRedirect
			}
			response, err := sender.Do(out)
			if err != nil {
				unreachable(rw, err)
				return
			}
			defer response.Body.Close()
			// Read it all first, so a cut connection is an error and not a short 200.
			data, err := io.ReadAll(io.LimitReader(response.Body, maxResponseBody+1))
			if err != nil {
				unreachable(rw, err)
				return
			}
			if len(data) > maxResponseBody {
				http.Error(rw, "store response too large", http.StatusBadGateway)
				return
			}
			for _, name := range proxyResponseHeaders {
				if values := response.Header.Values(name); len(values) > 0 {
					rw.Header()[name] = values
				}
			}
			rw.Header().Set("Content-Length", strconv.Itoa(len(data)))
			rw.WriteHeader(response.StatusCode)
			_, _ = rw.Write(data)
		})
	}
}

func unreachable(rw http.ResponseWriter, err error) {
	kind := "network"
	var netErr net.Error
	if errors.Is(err, context.DeadlineExceeded) || (errors.As(err, &netErr) && netErr.Timeout()) {
		kind = "timeout"
	}
	rw.Header().Set(errorHeader, kind)
	http.Error(rw, "store unreachable", http.StatusBadGateway)
}

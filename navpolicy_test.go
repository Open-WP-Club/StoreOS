package main

import "testing"

func TestNavAllowed(t *testing.T) {
	for _, c := range []struct {
		url, scheme, host string
		want              bool
	}{
		{"wails://localhost/", "wails", "localhost", true},
		{"wails://localhost/#/orders", "wails", "localhost", true},
		{"WAILS://LOCALHOST", "wails", "localhost", true},
		{"about:blank", "wails", "localhost", true},
		{"http://wails.localhost/", "http", "wails.localhost", true},
		{"http://wails.localhost:34115/x", "http", "wails.localhost", true},
		{"https://wails.localhost/", "http", "wails.localhost", false},
		{"http://wails.localhost.evil.example/", "http", "wails.localhost", false},
		{"http://wails.localhost@evil.example/", "http", "wails.localhost", false},
		{"http://evil.example@wails.localhost/", "http", "wails.localhost", false},
		{"wails://evil/", "wails", "localhost", false},
		{"https://example.com/", "wails", "localhost", false},
		{"http://localhost:5173/", "wails", "localhost", false},
		{"file:///etc/passwd", "wails", "localhost", false},
		{"javascript:alert(1)", "wails", "localhost", false},
		{"data:text/html,x", "wails", "localhost", false},
		{"blob:wails://localhost/x", "wails", "localhost", false},
		{"", "wails", "localhost", false},
		{"%zz", "wails", "localhost", false},
	} {
		if got := navAllowed(c.url, c.scheme, c.host); got != c.want {
			t.Errorf("navAllowed(%q, %s, %s) = %v, want %v", c.url, c.scheme, c.host, got, c.want)
		}
	}
}

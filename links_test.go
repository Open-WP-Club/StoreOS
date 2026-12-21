package main

import "testing"

func TestAllowedExternal(t *testing.T) {
	for url, want := range map[string]bool{
		"https://example.com/wp-admin": true,
		"HTTPS://example.com":          true,
		"http://evil.example":          false,
		"file:///etc/passwd":           false,
		"javascript:alert(1)":          false,
		"data:text/html,x":             false,
		"https:":                       false,
		"https:///path":                false,
		"//example.com":                false,
		"":                             false,
		"https://exa mple.com/%zz":     false,
	} {
		if got := allowedExternal(url); got != want {
			t.Errorf("allowedExternal(%q) = %v, want %v", url, got, want)
		}
	}
}

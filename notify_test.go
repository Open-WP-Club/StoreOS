package main

import (
	"strings"
	"testing"
)

// Inputs mirror electron/__tests__/ipcValidation.test.js.
func TestSanitizeNotificationPayload(t *testing.T) {
	m := func(title, body any) map[string]any { return map[string]any{"title": title, "body": body} }
	withRoute := func(route any) map[string]any { p := m("t", "b"); p["route"] = route; return p }

	got, ok := sanitizeNotification(map[string]any{"title": "Hi", "body": "There", "route": "/orders/12"})
	if !ok || got != (notice{"Hi", "There", "/orders/12"}) {
		t.Errorf("valid payload: got %+v, %v", got, ok)
	}
	for _, p := range []any{
		m("Hi", ""),
		// The limit counts characters as JS does, not bytes.
		m(strings.Repeat("я", 500), "b"),
	} {
		if _, ok := sanitizeNotification(p); !ok {
			t.Errorf("rejected %v", p)
		}
	}
	for _, p := range []any{
		nil, "x", m(1.0, "b"), m("", "b"), m("t", nil),
		m(strings.Repeat("a", 501), "b"), m("t", strings.Repeat("a", 501)),
		m(strings.Repeat("😀", 251), "b"),
		withRoute("https://evil.com"), withRoute("//evil.com"), withRoute("javascript:alert(1)"),
		withRoute(5.0), withRoute(nil), withRoute("/a\n"),
	} {
		if _, ok := sanitizeNotification(p); ok {
			t.Errorf("accepted %v", p)
		}
	}
}

func TestWpAdminURL(t *testing.T) {
	for raw, want := range map[string]bool{
		"https://shop.test/wp-admin":     true,
		"HTTP://LocalHost:8080/wp-admin": true,
		"http://shop.test/wp-admin":      false,
		"http://localhost.evil.com/":     false,
		"http://127.0.0.1/":              false,
		"file:///etc/passwd":             false,
		"javascript:alert(1)":            false,
		"https://":                       false,
		"":                               false,
	} {
		if _, ok := wpAdminURL(raw); ok != want {
			t.Errorf("wpAdminURL(%q) = %v, want %v", raw, ok, want)
		}
	}
}

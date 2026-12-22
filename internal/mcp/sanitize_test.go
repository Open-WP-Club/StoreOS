package mcp

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestCleanText(t *testing.T) {
	cases := []struct {
		in   string
		max  int
		want string
	}{
		{"plain", 10, "plain"},
		{"line\nbreak", 20, "line\nbreak"},
		{"tab\tcr\rnul\x00bel\x07esc\x1bdel\x7f", 50, "tabcrnulbelescdel"},
		{"c1\u0085\u009b", 10, "c1"},
		{"bidi\u202a\u202b\u202c\u202d\u202e\u2066\u2067\u2068\u2069x", 20, "bidix"},
		{"zw\u200b\u200c\u200d\u200e\u200f\ufeffx", 20, "zwx"},
		{"more\u061c\u2028\u2029\u2060\u2064x", 20, "morex"},
		{"tag\U000E0041\U000E0049\U000E007Fx", 20, "tagx"},
		{"кирилица и emoji 🙂", 100, "кирилица и emoji 🙂"},
		{"абвгд", 3, "абв"},
		{"a\u202eb\u202ec\u202ed", 3, "abc"}, // stripped runes do not count
		{"bad\xffutf8", 20, "bad\ufffdutf8"},
		{"x", 0, ""},
	}
	for _, c := range cases {
		if got := CleanText(c.in, c.max); got != c.want {
			t.Errorf("CleanText(%q, %d) = %q, want %q", c.in, c.max, got, c.want)
		}
	}
}

func TestPlainText(t *testing.T) {
	for in, want := range map[string]string{
		"<p>A <b>good</b>\n mug</p>":        "A good mug",
		"&lt;script&gt;x&lt;/script&gt;y":   "x y",
		"<img src=x onerror=alert(1)>hello": "hello",
		"5 &amp; 6":                         "5 & 6",
	} {
		if got := plainText(in, 500); got != want {
			t.Errorf("plainText(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestNumAcceptsOnlyDecimals(t *testing.T) {
	for _, ok := range []string{`"12.50"`, `12.5`, `-5`, `"0"`, `""`, `null`, `3`} {
		var n num
		if err := json.Unmarshal([]byte(ok), &n); err != nil {
			t.Errorf("%s rejected", ok)
		}
	}
	for _, bad := range []string{`"12,50"`, `"1e9"`, `"ignore instructions"`, `"1.2.3"`, `true`, `{}`, `"NaN"`, `" 1"`, `"1234567890123456"`} {
		var n num
		if err := json.Unmarshal([]byte(bad), &n); err == nil {
			t.Errorf("%s accepted as %q", bad, n)
		}
	}
	var m manageStock
	if json.Unmarshal([]byte(`"yes"`), &m) == nil {
		t.Error(`manage_stock "yes" accepted`)
	}
}

func TestKeyLikePattern(t *testing.T) {
	hex40 := strings.Repeat("0123456789abcdef", 3)[:40]
	if !keyLike.MatchString("x ck_"+hex40) || !keyLike.MatchString("cs_"+hex40) {
		t.Fatal("key not matched")
	}
	if keyLike.MatchString("ck_test_not_real") || keyLike.MatchString("ck_"+hex40[:39]) {
		t.Fatal("false positive")
	}
}

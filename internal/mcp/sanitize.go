package mcp

import (
	"errors"
	"html"
	"regexp"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf8"
)

// invisible reports runes that can hide or reorder text for a reader or a model: control
// characters except '\n' (C0, DEL, C1), all format characters (Cf: bidi controls, zero-width
// characters, soft hyphen, BOM, interlinear annotations, Unicode tags used for "ASCII
// smuggling"), other default-ignorable code points (Hangul fillers, U+034F, U+17B4-17B5, ...),
// variation selectors, line/paragraph separators and the whole U+E0000-E0FFF block.
// Emoji lose their variation selectors and ZWJ sequences split into their parts; accepted.
func invisible(r rune) bool {
	switch {
	case r == '\n':
		return false
	case r < 0x20, r >= 0x7F && r <= 0x9F:
		return true
	case r == 0x2028, r == 0x2029, r >= 0xE0000 && r <= 0xE0FFF:
		return true
	}
	return unicode.In(r, unicode.Cf, unicode.Other_Default_Ignorable_Code_Point, unicode.Variation_Selector)
}

// CleanText drops control, bidi and zero-width characters (invalid UTF-8 becomes U+FFFD)
// and cuts the result to max runes.
func CleanText(s string, max int) string {
	if max <= 0 {
		return ""
	}
	var b strings.Builder
	n := 0
	for _, r := range s {
		if invisible(r) {
			continue
		}
		if n == max {
			break
		}
		b.WriteRune(r)
		n++
	}
	return b.String()
}

var tagRe = regexp.MustCompile(`(?s)<[^>]*>`)

// plainText strips HTML tags, decodes entities and cleans the result.
func plainText(s string, max int) string {
	s = tagRe.ReplaceAllString(s, " ")
	s = html.UnescapeString(s)
	s = tagRe.ReplaceAllString(s, " ") // entity-encoded tags decode into tags; drop those too
	return CleanText(strings.Join(strings.Fields(s), " "), max)
}

// keyLike matches WooCommerce REST API keys. They are redacted from store data (raw and final).
var keyLike = regexp.MustCompile(`(ck|cs)_[0-9a-f]{40}`)

// redactKeys replaces key-like strings. The pattern has no quotes or backslashes, so the JSON
// stays valid.
func redactKeys(b []byte) []byte { return keyLike.ReplaceAll(b, []byte("[redacted]")) }

var numRe = regexp.MustCompile(`^-?[0-9]{1,15}(\.[0-9]{1,8})?$`)

var errBadNumber = errors.New("bad number")

// num is a decimal from the store (money, quantities, counts). The store sends these as JSON
// numbers or strings; only a plain decimal is accepted, so the field can never carry text.
// "" and null decode to empty, which is omitted on output.
type num string

func (n *num) UnmarshalJSON(b []byte) error {
	s := string(b)
	if s == "null" {
		*n = ""
		return nil
	}
	if strings.HasPrefix(s, `"`) {
		u, err := strconv.Unquote(s)
		if err != nil {
			return errBadNumber
		}
		s = u
	}
	if s == "" {
		*n = ""
		return nil
	}
	if !numRe.MatchString(s) {
		return errBadNumber
	}
	*n = num(s)
	return nil
}

// manageStock is WooCommerce's manage_stock: true, false, or "parent" on a variation.
type manageStock string

func (m *manageStock) UnmarshalJSON(b []byte) error {
	switch string(b) {
	case "true", "false", `"parent"`:
		*m = manageStock(strings.Trim(string(b), `"`))
		return nil
	case "null":
		*m = ""
		return nil
	}
	return errBadNumber
}

func (m manageStock) MarshalJSON() ([]byte, error) {
	switch m {
	case "true", "false":
		return []byte(m), nil
	case "parent":
		return []byte(`"parent"`), nil
	}
	return []byte("null"), nil
}

func runeLen(s string) int { return utf8.RuneCountInString(s) }

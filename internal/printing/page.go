package printing

import (
	"math"
	"regexp"
	"strconv"
	"strings"
)

// Page is the paper size from the document's @page rule, in mm. H == 0 means "auto": a roll that
// is as long as the content.
type Page struct {
	W, H  float64
	Named bool // A4 and friends: a sheet of labels, not a roll
}

// pad is extra paper height for roll labels: a label box exactly as tall as the page spills a blank
// page after it in WebKit. Sheets (named, or anything A5-sized and up) and receipts get none.
func (p Page) pad() float64 {
	if p.H > 0 && !p.Named && p.W < 148 && p.H < 148 {
		return 0.5
	}
	return 0
}

var (
	pageRule  = regexp.MustCompile(`(?is)@page\s*\{[^}]*?\bsize\s*:\s*([^;}]+)`)
	lengthRe  = regexp.MustCompile(`^(\d+(?:\.\d+)?)(mm|cm|in|pt|px)$`)
	namedSize = map[string]Page{"a3": {297, 420, true}, "a4": {210, 297, true}, "a5": {148, 210, true}, "letter": {215.9, 279.4, true}}
	unitMM    = map[string]float64{"mm": 1, "cm": 10, "in": 25.4, "pt": 25.4 / 72, "px": 25.4 / 96}
	// defaultPage is the 80 mm receipt roll.
	defaultPage = Page{W: 80}
)

// ParsePage reads `@page { size: ... }`. Anything unreadable or absurd gives the receipt roll.
func ParsePage(html string) Page {
	m := pageRule.FindStringSubmatch(html)
	if m == nil {
		return defaultPage
	}
	var lens []float64 // 0 = auto
	var named *Page
	landscape := false
	for _, tok := range strings.Fields(strings.ToLower(m[1])) {
		if p, ok := namedSize[tok]; ok {
			named = &p
		} else if tok == "landscape" {
			landscape = true
		} else if tok == "auto" {
			lens = append(lens, 0)
		} else if l := lengthRe.FindStringSubmatch(tok); l != nil {
			v, _ := strconv.ParseFloat(l[1], 64)
			lens = append(lens, v*unitMM[l[2]])
		} else if tok != "portrait" {
			return defaultPage
		}
	}
	var p Page
	switch {
	case named != nil && len(lens) == 0:
		p = *named
		if landscape {
			p.W, p.H = p.H, p.W
		}
	case named == nil && len(lens) == 1:
		p = Page{W: lens[0], H: lens[0]}
	case named == nil && len(lens) == 2:
		p = Page{W: lens[0], H: lens[1]}
	default:
		return defaultPage
	}
	if p.W < 10 || p.W > 1000 || (p.H != 0 && (p.H < 10 || p.H > 3000)) {
		return defaultPage
	}
	return p
}

// Paper is the sheet to print on (mm), as printing_darwin.m works it out: an auto-height roll is as long as
// the content (contentPx, CSS px) plus 2 mm, never shorter than it is wide + 1 mm (a portrait
// roll; the driver would otherwise swap it); a fixed page gets pad(). Like NSPrintInfo, the
// paper is always upright (w, h) and landscape is a separate flag, set only for an explicit
// page that is wider than tall.
func (p Page) Paper(contentPx float64) (w, h float64, landscape bool) {
	h = p.H + p.pad()
	if p.H <= 0 {
		h = math.Max(p.W+1, math.Ceil(contentPx*25.4/96)+2)
	}
	if p.H > 0 && p.W > h {
		return h, p.W, true
	}
	return p.W, h, false
}

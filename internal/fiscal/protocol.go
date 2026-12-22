// Package fiscal drives a Datecs FP fiscal device (ported from the old Electron app): the Datecs FP
// serial protocol. UNTESTED against real hardware (like the JS it comes from); command numbers and
// VAT letters must be checked against the device manual. Ported faithfully, not "fixed".
package fiscal

import (
	"bytes"
	"math"
	"strconv"
	"strings"
	"unicode/utf16"
)

const (
	CmdOpen   = 0x30 // open fiscal receipt: Op \t Pass \t Till \t
	CmdSale   = 0x31 // register sale: Name \t Tax \t Price \t Qty \t DiscType \t DiscValue \t
	CmdPay    = 0x35 // payment: Mode \t Amount \t (0 = cash, 1 = card on most firmwares)
	CmdClose  = 0x38 // close fiscal receipt
	CmdCancel = 0x3c // cancel (void) open fiscal receipt
	CmdReport = 0x45 // daily report: 'X' or 'Z' \t

	SOH = 0x01
	EOT = 0x04
	ENQ = 0x05
	ETX = 0x03
	NAK = 0x15
	SYN = 0x16
)

// CleanText: free text must not carry control bytes (tab is the field separator, 05/03 are frame markers).
func CleanText(s string) string {
	return strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, s)
}

// EncodeCp1251 maps ASCII and А-я; everything else becomes '?'.
func EncodeCp1251(s string) []byte {
	out := make([]byte, 0, len(s))
	for _, r := range s {
		switch {
		case r < 0x80:
			out = append(out, byte(r))
		case r >= 0x410 && r <= 0x44f:
			out = append(out, byte(r-0x410+0xc0))
		default:
			out = append(out, '?')
		}
	}
	return out
}

// BCC is the sum of bytes LEN..ENQ as 4 ASCII bytes (each nibble + 0x30).
func BCC(b []byte) []byte {
	var sum uint16
	for _, v := range b {
		sum += uint16(v)
	}
	return []byte{
		byte(sum>>12&0xf) + 0x30, byte(sum>>8&0xf) + 0x30, byte(sum>>4&0xf) + 0x30, byte(sum&0xf) + 0x30,
	}
}

// BuildFrame returns <01><LEN><SEQ><CMD><DATA><05><BCC><03>; LEN = 0x20 + 4 + data length.
func BuildFrame(seq, cmd byte, data string) []byte {
	d := EncodeCp1251(data)
	body := append([]byte{byte(0x20 + 4 + len(d)), seq, cmd}, d...)
	body = append(body, ENQ)
	frame := append([]byte{SOH}, body...)
	frame = append(frame, BCC(body)...)
	return append(frame, ETX)
}

func NextSeq(seq byte) byte {
	if seq >= 0xff {
		return 0x20
	}
	return seq + 1
}

// Response is one parsed device frame.
type Response struct {
	Seq, Cmd byte
	Fields   []string
	Status   []byte
}

// ParseResponse parses <01><LEN><SEQ><CMD><DATA><04><STATUS x8><05><BCC><03>; nil if malformed or
// the checksum is wrong.
func ParseResponse(buf []byte) *Response {
	start := bytes.IndexByte(buf, SOH)
	end := bytes.LastIndexByte(buf, ETX)
	if start < 0 || end < start+8 {
		return nil
	}
	body := buf[start+1 : end-4] // LEN..ENQ
	if body[len(body)-1] != ENQ {
		return nil
	}
	if !bytes.Equal(BCC(body), buf[end-4:end]) {
		return nil
	}
	eotAt := bytes.IndexByte(body[3:], EOT)
	if eotAt < 0 {
		return nil
	}
	eot := eotAt + 3
	text := make([]rune, 0, eot-3) // latin1
	for _, c := range body[3:eot] {
		text = append(text, rune(c))
	}
	return &Response{
		Seq:    body[1],
		Cmd:    body[2],
		Fields: strings.Split(string(text), "\t"),
		Status: body[eot+1 : len(body)-1],
	}
}

// IsOk: the device error code is the first field; 0 means OK. JS used Number(), so an empty first
// field counts as 0 there and here.
func IsOk(r *Response) bool {
	if r == nil {
		return false
	}
	f := strings.TrimSpace(r.Fields[0])
	if f == "" {
		return true
	}
	n, err := strconv.ParseFloat(f, 64)
	return err == nil && n == 0
}

func money(n float64) string {
	return strconv.FormatFloat(math.Floor(n*100+0.5)/100, 'f', 2, 64)
}

func qty(n float64) string {
	return strconv.FormatFloat(math.Floor(n*1000+0.5)/1000, 'f', -1, 64)
}

func CmdOpenData(op, pass string, till int) string {
	return op + "\t" + pass + "\t" + strconv.Itoa(till) + "\t"
}

// Line is one sale line; Discount is absolute (DiscType 4) so line totals stay exact.
type Line struct {
	Name     string
	TaxGroup string
	Price    float64
	Quantity float64
	Discount float64
}

func CmdSaleData(l Line) string {
	units := utf16.Encode([]rune(CleanText(l.Name))) // JS slice(0, 36) counts UTF-16 units
	if len(units) > 36 {
		units = units[:36]
	}
	name := string(utf16.Decode(units))
	kind, value := "0", ""
	if l.Discount > 0 {
		kind, value = "4", money(l.Discount)
	}
	return name + "\t" + l.TaxGroup + "\t" + money(l.Price) + "\t" + qty(l.Quantity) + "\t" + kind + "\t" + value + "\t"
}

func CmdPayData(mode string, amount float64) string {
	m := "0"
	if mode == "card" {
		m = "1"
	}
	return m + "\t" + money(amount) + "\t"
}

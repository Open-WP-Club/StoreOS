package fiscal

import (
	"bytes"
	"strings"
	"testing"
)

// reply builds a device frame: <01><LEN><SEQ><CMD><DATA><04><STATUS x8><05><BCC><03>
func reply(seq, cmd byte, data string) []byte {
	body := []byte{byte(0x20 + 4 + len(data) + 9), seq, cmd}
	body = append(body, []byte(data)...)
	body = append(body, 0x04)
	body = append(body, bytes.Repeat([]byte{0x80}, 8)...)
	body = append(body, 0x05)
	out := append([]byte{0x01}, body...)
	out = append(out, BCC(body)...)
	return append(out, 0x03)
}

func TestBuildKnownFrame(t *testing.T) {
	// LEN=0x24 SEQ=0x20 CMD=0x30 ENQ=0x05 -> sum 0x79 -> "0079" as nibble+0x30
	want := []byte{0x01, 0x24, 0x20, 0x30, 0x05, 0x30, 0x30, 0x37, 0x39, 0x03}
	if got := BuildFrame(0x20, 0x30, ""); !bytes.Equal(got, want) {
		t.Fatalf("got % x want % x", got, want)
	}
}

func TestLenCountsDataAndChecksumCoversIt(t *testing.T) {
	f := BuildFrame(0x21, CmdSale, "ab")
	if f[1] != 0x20+4+2 {
		t.Fatalf("len %x", f[1])
	}
	if !bytes.Equal(f[len(f)-5:len(f)-1], BCC(f[1:len(f)-5])) {
		t.Fatal("checksum mismatch")
	}
}

func TestCp1251(t *testing.T) {
	if got := EncodeCp1251("Аб\tя"); !bytes.Equal(got, []byte{0xc0, 0xe1, 0x09, 0xff}) {
		t.Fatalf("% x", got)
	}
	if got := EncodeCp1251("é€"); !bytes.Equal(got, []byte("??")) {
		t.Fatalf("% x", got)
	}
}

func TestSaleAndPayData(t *testing.T) {
	cases := []struct{ got, want string }{
		{CmdSaleData(Line{Name: "X", TaxGroup: "Б", Price: 2.5, Quantity: 3, Discount: 1}), "X\tБ\t2.50\t3\t4\t1.00\t"},
		{CmdSaleData(Line{Name: "X", TaxGroup: "Б", Price: 2, Quantity: 1}), "X\tБ\t2.00\t1\t0\t\t"},
		{CmdSaleData(Line{Name: "X", TaxGroup: "Б", Price: 1, Quantity: 0.5}), "X\tБ\t1.00\t0.5\t0\t\t"},
		{CmdPayData("card", 5), "1\t5.00\t"},
		{CmdPayData("cash", 5), "0\t5.00\t"},
		{CmdOpenData("1", "0000", 1), "1\t0000\t1\t"},
	}
	for _, c := range cases {
		if c.got != c.want {
			t.Errorf("got %q want %q", c.got, c.want)
		}
	}
}

func TestSaleNameTruncatedTo36Units(t *testing.T) {
	d := CmdSaleData(Line{Name: strings.Repeat("я", 40), TaxGroup: "А", Price: 1, Quantity: 1})
	if name := strings.SplitN(d, "\t", 2)[0]; name != strings.Repeat("я", 36) {
		t.Fatalf("name %q", name)
	}
}

func TestParseResponse(t *testing.T) {
	r := reply(0x22, 0x30, "0\t12\t")
	got := ParseResponse(r)
	if got == nil || got.Seq != 0x22 || got.Cmd != 0x30 || strings.Join(got.Fields, "|") != "0|12|" {
		t.Fatalf("%+v", got)
	}
	bad := append([]byte(nil), r...)
	bad[3] ^= 1
	if ParseResponse(bad) != nil || ParseResponse([]byte{1, 2, 3}) != nil {
		t.Fatal("corrupt frame accepted")
	}
}

func TestControlCharsInText(t *testing.T) {
	if got := CleanText("a\tb\nc\r\x00d\x1fe\x7ff"); got != "a b c  d e f" {
		t.Fatalf("%q", got)
	}
	if EncodeCp1251("a\tb")[1] != 0x09 {
		t.Fatal("separator lost")
	}
	data := CmdSaleData(Line{Name: "x\ty\x05z\x03", TaxGroup: "Б", Price: 1, Quantity: 1})
	f := BuildFrame(0x20, CmdSale, data)
	payload := f[4 : len(f)-6]
	if n := len(bytes.Split(payload, []byte{'\t'})); n != 7 {
		t.Fatalf("fields %d", n)
	}
	if bytes.IndexByte(payload, 5) >= 0 || bytes.IndexByte(payload, 3) >= 0 || !bytes.HasPrefix(payload, []byte("x y z ")) {
		t.Fatalf("frame bytes leaked: %q", payload)
	}
}

func TestNextSeqWraps(t *testing.T) {
	for _, c := range [][2]byte{{0x1f, 0x20}, {0x20, 0x21}, {0xfe, 0xff}, {0xff, 0x20}} {
		if got := NextSeq(c[0]); got != c[1] {
			t.Errorf("NextSeq(%x)=%x want %x", c[0], got, c[1])
		}
	}
}

// Expected bytes were taken from the old Electron implementation (buildFrame(0x20, CMD.SALE, ...)).
func TestBuildFrameCyrillic(t *testing.T) {
	data := CmdSaleData(Line{Name: "Хляб", TaxGroup: "Б", Price: 2, Quantity: 1})
	want := []byte{
		0x01, 0x35, 0x20, 0x31, 0xd5, 0xeb, 0xff, 0xe1, 0x09, 0xc1, 0x09, 0x32, 0x2e, 0x30, 0x30,
		0x09, 0x31, 0x09, 0x30, 0x09, 0x09, 0x05, 0x30, 0x36, 0x34, 0x33, 0x03,
	}
	if got := BuildFrame(0x20, CmdSale, data); !bytes.Equal(got, want) {
		t.Fatalf("got % x want % x", got, want)
	}
}

// Expected strings are what Math.round(n*100)/100 .toFixed(2) and String(Math.round(n*1000)/1000)
// give in node.
func TestRoundingMatchesJS(t *testing.T) {
	a, b := 0.1, 0.2
	for _, c := range []struct {
		n          float64
		money, qty string
	}{
		{1.005, "1.00", "1.005"},
		{a + b, "0.30", "0.3"},
		{2.675, "2.68", "2.675"},
		{1.0005, "1.00", "1.001"},
		{2.6755, "2.68", "2.676"},
		{1234567.891, "1234567.89", "1234567.891"},
	} {
		if got := CmdPayData("cash", c.n); got != "0\t"+c.money+"\t" {
			t.Errorf("money(%v)=%q want %s", c.n, got, c.money)
		}
		if got := CmdSaleData(Line{Name: "X", TaxGroup: "Б", Quantity: c.n}); !strings.Contains(got, "\t0.00\t"+c.qty+"\t") {
			t.Errorf("qty(%v)=%q want %s", c.n, got, c.qty)
		}
	}
}

func TestEmptyFirstFieldIsOk(t *testing.T) {
	r := ParseResponse(reply(0x20, CmdReport, "\t"))
	if r == nil || r.Fields[0] != "" || !IsOk(r) {
		t.Fatalf("%+v", r)
	}
	if IsOk(ParseResponse(reply(0x20, CmdReport, "-1\t"))) {
		t.Fatal("-1 is not ok")
	}
}

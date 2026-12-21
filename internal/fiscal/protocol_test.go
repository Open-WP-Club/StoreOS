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

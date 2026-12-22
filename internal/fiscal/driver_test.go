package fiscal

import (
	"errors"
	"math"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakePort answers each written frame via respond(frame, n); it never touches a real serial port.
type fakePort struct {
	mu      sync.Mutex
	sent    [][]byte
	rx      chan []byte
	respond func(frame []byte, n int) []byte
	closed  bool
}

func newFake(respond func([]byte, int) []byte) *fakePort {
	return &fakePort{rx: make(chan []byte, 64), respond: respond}
}

func (p *fakePort) Write(b []byte) (int, error) {
	p.mu.Lock()
	p.sent = append(p.sent, append([]byte(nil), b...))
	n := len(p.sent)
	p.mu.Unlock()
	if r := p.respond(b, n); r != nil {
		p.rx <- r
	}
	return len(b), nil
}

func (p *fakePort) Read(b []byte) (int, error) {
	select {
	case d := <-p.rx:
		return copy(b, d), nil
	case <-time.After(2 * time.Millisecond):
		return 0, nil
	}
}

func (p *fakePort) Close() error { p.closed = true; return nil }

func (p *fakePort) cmds() []byte {
	var out []byte
	for _, f := range p.sent {
		out = append(out, f[3])
	}
	return out
}

func okReply(f []byte, _ int) []byte { return reply(f[2], f[3], "0\t") }

var sale = struct {
	lines []Line
	pays  []Payment
}{[]Line{{Name: "Хляб", TaxGroup: "Б", Price: 2, Quantity: 1}}, []Payment{{"cash", 2}}}

func TestSaleRunsOpenLinesPayClose(t *testing.T) {
	p := newFake(okReply)
	if err := NewDriver(p, Options{}).Sale(sale.lines, sale.pays); err != nil {
		t.Fatal(err)
	}
	if string(p.cmds()) != string([]byte{CmdOpen, CmdSale, CmdPay, CmdClose}) {
		t.Fatalf("% x", p.cmds())
	}
}

func TestSaleCancelsWhenLineRejected(t *testing.T) {
	p := newFake(func(f []byte, _ int) []byte {
		if f[3] == CmdSale {
			return reply(f[2], f[3], "-111001\t")
		}
		return reply(f[2], f[3], "0\t")
	})
	err := NewDriver(p, Options{}).Sale(sale.lines, sale.pays)
	if err == nil || !strings.Contains(err.Error(), "-111001") {
		t.Fatalf("err %v", err)
	}
	var amb *AmbiguousError
	if errors.As(err, &amb) {
		t.Fatal("line failure must not be ambiguous")
	}
	if string(p.cmds()) != string([]byte{CmdOpen, CmdSale, CmdCancel}) {
		t.Fatalf("% x", p.cmds())
	}
}

func TestFailedCancelIsAmbiguous(t *testing.T) {
	failing := func(cancelCode string) *fakePort {
		return newFake(func(f []byte, _ int) []byte {
			switch f[3] {
			case CmdSale:
				return reply(f[2], f[3], "-111001\t")
			case CmdCancel:
				return reply(f[2], f[3], cancelCode)
			}
			return reply(f[2], f[3], "0\t")
		})
	}
	err := NewDriver(failing("-2\t"), Options{}).Sale(sale.lines, sale.pays)
	var amb *AmbiguousError
	if !errors.As(err, &amb) || !strings.Contains(err.Error(), "-111001") || !strings.Contains(err.Error(), "-2") {
		t.Fatalf("line+cancel failure must be ambiguous and name both: %v", err)
	}
	err = NewDriver(failing("0\t"), Options{}).Sale(sale.lines, sale.pays)
	if err == nil || errors.As(err, &amb) {
		t.Fatalf("clean cancel must stay plain: %v", err)
	}
}

func TestFailedCloseIsAmbiguousAndNotRetried(t *testing.T) {
	p := newFake(func(f []byte, _ int) []byte {
		if f[3] == CmdClose {
			return reply(f[2], f[3], "-1\t")
		}
		return reply(f[2], f[3], "0\t")
	})
	err := NewDriver(p, Options{}).Sale(sale.lines, sale.pays)
	var amb *AmbiguousError
	if !errors.As(err, &amb) {
		t.Fatalf("want ambiguous, got %v", err)
	}
	if string(p.cmds()) != string([]byte{CmdOpen, CmdSale, CmdPay, CmdClose}) { // no cancel, no resend
		t.Fatalf("% x", p.cmds())
	}
}

func TestNakResendsThenGivesUp(t *testing.T) {
	p := newFake(func(f []byte, n int) []byte {
		if n == 1 {
			return []byte{NAK}
		}
		return okReply(f, n)
	})
	if err := NewDriver(p, Options{}).Report("X"); err != nil || len(p.sent) != 2 {
		t.Fatalf("err %v sent %d", err, len(p.sent))
	}
	always := newFake(func([]byte, int) []byte { return []byte{NAK} })
	err := NewDriver(always, Options{}).Report("X")
	if err == nil || !strings.Contains(err.Error(), "NAK") || len(always.sent) != 4 { // 1 + 3 resends
		t.Fatalf("err %v sent %d", err, len(always.sent))
	}
}

// later queues data on the port after d, like a device that is slow or busy.
func (p *fakePort) later(d time.Duration, b []byte) {
	go func() { time.Sleep(d); p.rx <- b }()
}

// Timeout 100ms: SYN at 60ms and 120ms, reply at 180ms. Only a deadline that moves with each SYN
// survives to 180ms; without SYN handling the request times out at 100ms.
func TestSynExtendsTimer(t *testing.T) {
	const to = 100 * time.Millisecond
	var p *fakePort
	p = newFake(func(f []byte, n int) []byte {
		p.later(6*to/10, []byte{SYN})
		p.later(12*to/10, []byte{SYN})
		p.later(18*to/10, okReply(f, n))
		return nil
	})
	if err := NewDriver(p, Options{Timeout: to}).Report("Z"); err != nil {
		t.Fatal(err)
	}
	if len(p.sent) != 1 {
		t.Fatalf("SYN must not cause a resend, sent %d", len(p.sent))
	}
}

func TestNoSynTimesOut(t *testing.T) {
	const to = 100 * time.Millisecond
	var p *fakePort
	p = newFake(func(f []byte, n int) []byte {
		p.later(18*to/10, okReply(f, n))
		return nil
	})
	err := NewDriver(p, Options{Timeout: to}).Report("Z")
	if err == nil || !strings.Contains(err.Error(), "timeout") {
		t.Fatalf("err %v", err)
	}
}

// A device that keeps answering SYN must not hold the request forever.
func synStream(p *fakePort) {
	for i := 1; i <= 40; i++ {
		p.later(time.Duration(i)*15*time.Millisecond, []byte{SYN})
	}
}

func TestSynStreamHitsAbsoluteCap(t *testing.T) {
	var p *fakePort
	p = newFake(func([]byte, int) []byte { synStream(p); return nil })
	start := time.Now()
	err := NewDriver(p, Options{Timeout: 50 * time.Millisecond, MaxTotal: 120 * time.Millisecond}).Report("X")
	if err == nil || !strings.Contains(err.Error(), "timeout") {
		t.Fatalf("err %v", err)
	}
	if el := time.Since(start); el > 400*time.Millisecond {
		t.Fatalf("took %v", el)
	}
}

func TestCapOnCloseIsAmbiguous(t *testing.T) {
	var p *fakePort
	p = newFake(func(f []byte, n int) []byte {
		if f[3] == CmdClose {
			synStream(p)
			return nil
		}
		return okReply(f, n)
	})
	err := NewDriver(p, Options{Timeout: 50 * time.Millisecond, MaxTotal: 120 * time.Millisecond}).Sale(sale.lines, sale.pays)
	var amb *AmbiguousError
	if !errors.As(err, &amb) || !strings.Contains(err.Error(), "timeout") {
		t.Fatalf("want ambiguous timeout, got %v", err)
	}
}

func TestFirstSeqIs0x20(t *testing.T) {
	p := newFake(okReply)
	NewDriver(p, Options{}).Report("X")
	if p.sent[0][2] != 0x20 {
		t.Fatalf("first seq %x", p.sent[0][2])
	}
}

func TestServiceClosesPortOnTimeoutAndNak(t *testing.T) {
	dead := newFake(func([]byte, int) []byte { return nil })
	s := &Service{Open: func(string, int) (Port, error) { return dead, nil }, Timeout: 20 * time.Millisecond}
	if r := s.Report(map[string]any{"config": goodConfig()}); r.Success || !strings.Contains(r.Error, "timeout") || !dead.closed {
		t.Fatalf("%+v closed=%v", r, dead.closed)
	}
	nak := newFake(func([]byte, int) []byte { return []byte{NAK} })
	s = &Service{Open: func(string, int) (Port, error) { return nak, nil }}
	if r := s.Report(map[string]any{"config": goodConfig()}); r.Success || !strings.Contains(r.Error, "NAK") || !nak.closed {
		t.Fatalf("%+v closed=%v", r, nak.closed)
	}
}

func TestWrongSequenceIsIgnored(t *testing.T) {
	p := newFake(func(f []byte, n int) []byte {
		return append(reply(f[2]+5, f[3], "0\t"), okReply(f, n)...)
	})
	if err := NewDriver(p, Options{}).Report("X"); err != nil {
		t.Fatal(err)
	}
}

func TestReportKindDefaultsToX(t *testing.T) {
	p := newFake(okReply)
	NewDriver(p, Options{}).Report("anything")
	if got := string(p.sent[0][4:6]); got != "X\t" {
		t.Fatalf("%q", got)
	}
}

// --- bindings ---

func goodConfig() map[string]any {
	return map[string]any{"port": "/dev/ttyUSB0", "baud": 115200.0, "operator": "1", "password": "0000"}
}

func goodSale() map[string]any {
	return map[string]any{
		"config":   goodConfig(),
		"lines":    []any{map[string]any{"name": "A", "taxGroup": "Б", "price": 1.0, "quantity": 1.0, "discount": 0.0}},
		"payments": []any{map[string]any{"method": "cash", "amount": 1.0}},
	}
}

func TestValidateConfig(t *testing.T) {
	with := func(k string, v any) map[string]any {
		c := goodConfig()
		c[k] = v
		return map[string]any{"config": c}
	}
	if _, bad := ValidateConfig(map[string]any{"config": goodConfig()}); bad != "" {
		t.Fatal(bad)
	}
	if _, bad := ValidateConfig(with("port", "COM3")); bad != "" {
		t.Fatal(bad)
	}
	for _, c := range []struct {
		p    any
		want string
	}{
		{with("port", "/dev/tty; rm -rf /"), "invalid port"},
		{with("port", "/etc/passwd"), "invalid port"},
		{with("port", 5), "invalid port"},
		{with("baud", 1.0), "invalid baud"},
		{with("baud", "115200"), "invalid baud"},
		{with("password", "ab"), "invalid password"},
		{with("operator", "123456789"), "invalid operator"},
		{nil, "invalid port"},
		{"x", "invalid port"},
	} {
		if _, bad := ValidateConfig(c.p); bad != c.want {
			t.Errorf("%v: got %q want %q", c.p, bad, c.want)
		}
	}
}

func TestValidateSale(t *testing.T) {
	check := func(mut func(line, pay map[string]any), want string) {
		t.Helper()
		p := goodSale()
		mut(p["lines"].([]any)[0].(map[string]any), p["payments"].([]any)[0].(map[string]any))
		if _, _, bad := ValidateSale(p); bad != want {
			t.Errorf("got %q want %q", bad, want)
		}
	}
	check(func(l, p map[string]any) {}, "")
	for _, tax := range []any{"X", "Б\t9", "", "БВ", 5.0} {
		check(func(l, p map[string]any) { l["taxGroup"] = tax }, "invalid line")
	}
	for _, bad := range []any{-1.0, "1", nil, math.Inf(1), math.NaN()} {
		check(func(l, p map[string]any) { l["price"] = bad }, "invalid line")
		check(func(l, p map[string]any) { p["amount"] = bad }, "invalid payment")
	}
	check(func(l, p map[string]any) { l["quantity"] = 0.0 }, "invalid line")
	check(func(l, p map[string]any) { l["discount"] = nil }, "invalid line")
	check(func(l, p map[string]any) { delete(l, "discount") }, "")
	check(func(l, p map[string]any) { p["method"] = "other" }, "invalid payment")
	check(func(l, p map[string]any) { l["name"] = 1.0 }, "invalid line")
	for _, p := range []any{nil, map[string]any{}, map[string]any{"lines": []any{}, "payments": []any{}}} {
		if _, _, bad := ValidateSale(p); bad != "invalid sale" {
			t.Errorf("%v: %q", p, bad)
		}
	}
	many := goodSale()
	many["lines"] = make([]any, 201)
	if _, _, bad := ValidateSale(many); bad != "invalid sale" {
		t.Errorf("201 lines: %q", bad)
	}
}

func TestServiceNeverOpensPortForBadPayloads(t *testing.T) {
	opened := false
	s := &Service{Open: func(string, int) (Port, error) { opened = true; return nil, errors.New("no") }}
	bad := goodSale()
	bad["config"].(map[string]any)["port"] = "/etc/passwd"
	if r := s.Sale(bad); r.Success || r.Error != "invalid port" {
		t.Fatalf("%+v", r)
	}
	if r := s.Sale(map[string]any{}); r.Error != "invalid sale" {
		t.Fatalf("%+v", r)
	}
	if r := s.Report(nil); r.Error != "invalid port" {
		t.Fatalf("%+v", r)
	}
	if opened {
		t.Fatal("port opened")
	}
}

func TestServiceSaleReportsAmbiguousAndClosesPort(t *testing.T) {
	p := newFake(func(f []byte, _ int) []byte {
		if f[3] == CmdClose {
			return reply(f[2], f[3], "-1\t")
		}
		return reply(f[2], f[3], "0\t")
	})
	s := &Service{Open: func(string, int) (Port, error) { return p, nil }}
	r := s.Sale(goodSale())
	if r.Success || !r.Ambiguous || !p.closed {
		t.Fatalf("%+v closed=%v", r, p.closed)
	}
	if r := (&Service{Open: func(string, int) (Port, error) { return nil, errors.New("busy port") }}).Report(map[string]any{"config": goodConfig()}); r.Error != "busy port" || r.Ambiguous {
		t.Fatalf("%+v", r)
	}
}

func TestOneOperationAtATime(t *testing.T) {
	release := make(chan struct{})
	entered := make(chan struct{})
	p := newFake(okReply)
	s := &Service{Open: func(string, int) (Port, error) {
		close(entered)
		<-release
		return p, nil
	}}
	done := make(chan Result)
	go func() { done <- s.Report(map[string]any{"config": goodConfig()}) }()
	<-entered
	if r := s.Sale(goodSale()); r.Error != "fiscal device busy" {
		t.Fatalf("second op: %+v", r)
	}
	if r := s.Report(map[string]any{"config": goodConfig()}); r.Error != "fiscal device busy" {
		t.Fatalf("second report: %+v", r)
	}
	close(release)
	if r := <-done; !r.Success {
		t.Fatalf("first: %+v", r)
	}
	if len(p.sent) != 1 {
		t.Fatalf("sent %d", len(p.sent))
	}
}

package fiscal

import (
	"errors"
	"math"
	"regexp"
	"sync"
	"time"

	"go.bug.st/serial"
)

// Result is the shape the page expects (see FiscalSale/FiscalReport in src/types/electron.d.ts).
type Result struct {
	Success   bool   `json:"success"`
	Error     string `json:"error,omitempty"`
	Ambiguous bool   `json:"ambiguous,omitempty"`
}

var (
	portRe  = regexp.MustCompile(`^(/dev/[\w.-]+|COM\d{1,3})$`)
	digitRe = regexp.MustCompile(`^\d{1,8}$`)
	bauds   = []float64{9600, 19200, 38400, 57600, 115200}
)

type Config struct {
	Port               string
	Baud               int
	Operator, Password string
}

func asMap(v any) map[string]any { m, _ := v.(map[string]any); return m }

// ValidateConfig takes the untrusted page payload ({config: {...}}) and returns the config or the
// stable error strings (the page shows them).
func ValidateConfig(payload any) (Config, string) {
	c := asMap(asMap(payload)["config"])
	port, _ := c["port"].(string)
	if c == nil || !portRe.MatchString(port) {
		return Config{}, "invalid port"
	}
	baud, _ := c["baud"].(float64)
	known := false
	for _, b := range bauds {
		known = known || b == baud
	}
	if !known {
		return Config{}, "invalid baud"
	}
	cfg := Config{Port: port, Baud: int(baud)}
	for _, k := range []string{"operator", "password"} {
		s, _ := c[k].(string)
		if !digitRe.MatchString(s) {
			return Config{}, "invalid " + k
		}
		if k == "operator" {
			cfg.Operator = s
		} else {
			cfg.Password = s
		}
	}
	return cfg, ""
}

const taxGroups = "АБВГДЕЖЗ"

func num(v any, min float64) (float64, bool) {
	n, ok := v.(float64)
	return n, ok && !math.IsNaN(n) && !math.IsInf(n, 0) && n >= min
}

// ValidateSale mirrors validateSale in fiscal.js and returns the typed sale or an error string.
func ValidateSale(payload any) ([]Line, []Payment, string) {
	p := asMap(payload)
	rawLines, _ := p["lines"].([]any)
	rawPays, _ := p["payments"].([]any)
	if len(rawLines) == 0 || len(rawLines) > 200 || len(rawPays) == 0 || len(rawPays) > 10 {
		return nil, nil, "invalid sale"
	}
	var lines []Line
	for _, r := range rawLines {
		m := asMap(r)
		name, nameOK := m["name"].(string)
		tax, taxOK := m["taxGroup"].(string)
		taxOK = taxOK && len([]rune(tax)) == 1 && containsRune(taxGroups, []rune(tax)[0])
		price, priceOK := num(m["price"], 0)
		quantity, qtyOK := num(m["quantity"], 0)
		if m == nil || !nameOK || !taxOK || !priceOK || !qtyOK || quantity <= 0 {
			return nil, nil, "invalid line"
		}
		l := Line{Name: name, TaxGroup: tax, Price: price, Quantity: quantity}
		if raw, present := m["discount"]; present { // JS: only `undefined` is allowed to skip it
			d, ok := num(raw, 0)
			if !ok {
				return nil, nil, "invalid line"
			}
			l.Discount = d
		}
		lines = append(lines, l)
	}
	var pays []Payment
	for _, r := range rawPays {
		m := asMap(r)
		method, _ := m["method"].(string)
		amount, ok := num(m["amount"], 0)
		if m == nil || (method != "cash" && method != "card") || !ok {
			return nil, nil, "invalid payment"
		}
		pays = append(pays, Payment{method, amount})
	}
	return lines, pays, ""
}

func containsRune(s string, r rune) bool {
	for _, c := range s {
		if c == r {
			return true
		}
	}
	return false
}

// Service runs fiscal operations, one at a time. Open is injectable so tests never touch a port.
type Service struct {
	Open func(path string, baud int) (Port, error)
	// Timeout is the per-reply wait; zero means the driver default.
	Timeout time.Duration
	mu      sync.Mutex
}

func NewService() *Service { return &Service{Open: OpenSerial} }

// OpenSerial opens a real serial port (8N1) with a short read poll.
func OpenSerial(path string, baud int) (Port, error) {
	p, err := serial.Open(path, &serial.Mode{
		BaudRate: baud, DataBits: 8, Parity: serial.NoParity, StopBits: serial.OneStopBit,
	})
	if err != nil {
		return nil, err
	}
	// Drop bytes left over from an earlier session so they are not read as this one's replies.
	if err := p.ResetInputBuffer(); err != nil {
		p.Close()
		return nil, err
	}
	if err := p.SetReadTimeout(100 * time.Millisecond); err != nil {
		p.Close()
		return nil, err
	}
	return p, nil
}

func (s *Service) run(payload any, fn func(*Driver, Config) error) Result {
	cfg, bad := ValidateConfig(payload)
	if bad != "" {
		return Result{Error: bad}
	}
	if !s.mu.TryLock() {
		return Result{Error: "fiscal device busy"}
	}
	defer s.mu.Unlock()
	port, err := s.Open(cfg.Port, cfg.Baud)
	if err != nil {
		return Result{Error: err.Error()}
	}
	defer port.Close()
	err = fn(NewDriver(port, Options{Operator: cfg.Operator, Password: cfg.Password, Timeout: s.Timeout}), cfg)
	if err == nil {
		return Result{Success: true}
	}
	var amb *AmbiguousError
	return Result{Error: err.Error(), Ambiguous: errors.As(err, &amb)}
}

func (s *Service) Sale(payload any) Result {
	lines, pays, bad := ValidateSale(payload)
	if bad != "" {
		return Result{Error: bad}
	}
	return s.run(payload, func(d *Driver, _ Config) error { return d.Sale(lines, pays) })
}

func (s *Service) Report(payload any) Result {
	kind, _ := asMap(payload)["kind"].(string)
	return s.run(payload, func(d *Driver, _ Config) error { return d.Report(kind) })
}

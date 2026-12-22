package fiscal

import (
	"errors"
	"fmt"
	"time"
)

// Port is a serial port. Read must return (0, nil) when nothing arrived within its poll timeout
// (go.bug.st/serial does after SetReadTimeout), so a request can honour its own deadline.
type Port interface {
	Write([]byte) (int, error)
	Read([]byte) (int, error)
	Close() error
}

// AmbiguousError: closing the receipt failed, so its state on the device is unknown. The caller
// must NOT blindly retry (it could be a double sale).
type AmbiguousError struct{ Err error }

func (e *AmbiguousError) Error() string {
	return "close failed, receipt state unknown: " + e.Err.Error()
}
func (e *AmbiguousError) Unwrap() error { return e.Err }

type Options struct {
	Operator, Password string
	Till               int
	Timeout            time.Duration
	// MaxTotal caps one request however many SYNs keep extending Timeout (default 60 s).
	MaxTotal time.Duration
}

// Driver speaks the Datecs FP protocol over a Port. One request at a time; it is not safe for
// concurrent use (Service serialises whole operations).
type Driver struct {
	port Port
	opt  Options
	seq  byte
	buf  []byte
}

func NewDriver(p Port, o Options) *Driver {
	if o.Operator == "" {
		o.Operator = "1"
	}
	if o.Password == "" {
		o.Password = "0000"
	}
	if o.Till == 0 {
		o.Till = 1
	}
	if o.Timeout == 0 {
		o.Timeout = 3 * time.Second
	}
	if o.MaxTotal == 0 {
		o.MaxTotal = 60 * time.Second
	}
	return &Driver{port: p, opt: o, seq: 0x1f}
}

// request is one exchange. NAK resends the frame (up to 3 times); SYN means "busy" and extends the
// deadline (up to MaxTotal overall). Wrong-sequence or corrupt frames are dropped and waiting continues.
func (d *Driver) request(cmd byte, data string) (*Response, error) {
	d.seq = NextSeq(d.seq)
	frame := BuildFrame(d.seq, cmd, data)
	d.buf = nil
	tries := 0
	deadline := time.Now().Add(d.opt.Timeout)
	hardStop := time.Now().Add(d.opt.MaxTotal)
	if _, err := d.port.Write(frame); err != nil {
		return nil, err
	}
	chunk := make([]byte, 256)
	for {
		if now := time.Now(); now.After(deadline) || now.After(hardStop) {
			return nil, errors.New("fiscal device timeout")
		}
		n, err := d.port.Read(chunk)
		if err != nil {
			return nil, err
		}
		d.buf = append(d.buf, chunk[:n]...)
		for {
			for len(d.buf) > 0 && (d.buf[0] == SYN || d.buf[0] == NAK) {
				b := d.buf[0]
				d.buf = d.buf[1:]
				if b == SYN {
					deadline = time.Now().Add(d.opt.Timeout)
					continue
				}
				if tries++; tries > 3 {
					return nil, errors.New("fiscal device NAK")
				}
				if _, err := d.port.Write(frame); err != nil {
					return nil, err
				}
				deadline = time.Now().Add(d.opt.Timeout)
			}
			end := -1
			for i, b := range d.buf {
				if b == ETX {
					end = i
					break
				}
			}
			if end < 0 {
				break
			}
			res := ParseResponse(d.buf[:end+1])
			d.buf = d.buf[end+1:]
			if res != nil && res.Seq == d.seq {
				return res, nil
			}
		}
	}
}

func (d *Driver) call(cmd byte, data string) error {
	res, err := d.request(cmd, data)
	if err != nil {
		return err
	}
	if !IsOk(res) {
		return fmt.Errorf("fiscal error %s", res.Fields[0])
	}
	return nil
}

func (d *Driver) Report(kind string) error {
	k := "X"
	if kind == "Z" {
		k = "Z"
	}
	return d.call(CmdReport, k+"\t")
}

// Payment is cash or card.
type Payment struct {
	Method string
	Amount float64
}

// Sale runs the whole receipt and voids it if anything fails before close. A failed close returns
// *AmbiguousError.
func (d *Driver) Sale(lines []Line, payments []Payment) error {
	if err := d.call(CmdOpen, CmdOpenData(d.opt.Operator, d.opt.Password, d.opt.Till)); err != nil {
		return err
	}
	step := func() error {
		for _, l := range lines {
			if err := d.call(CmdSale, CmdSaleData(l)); err != nil {
				return err
			}
		}
		for _, p := range payments {
			if err := d.call(CmdPay, CmdPayData(p.Method, p.Amount)); err != nil {
				return err
			}
		}
		return nil
	}
	if err := step(); err != nil {
		if cerr := d.call(CmdCancel, ""); cerr != nil {
			// The receipt may still be open on the device: not safe to retry blindly.
			return &AmbiguousError{errors.Join(err, cerr)}
		}
		return err
	}
	if err := d.call(CmdClose, ""); err != nil {
		return &AmbiguousError{err}
	}
	return nil
}

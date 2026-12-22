//go:build windows

package winwv2

import (
	"fmt"
	"sync"
	"sync/atomic"
	"syscall"
	"unsafe"

	"golang.org/x/sys/windows"
)

// Obj is a COM interface pointer.
type Obj struct{ P unsafe.Pointer }

// Call runs vtable method idx (this is prepended). It returns the raw result (an HRESULT for
// almost everything here). Doubles go as math.Float64bits: the Go runtime copies the first four
// arguments into the XMM registers as well, which is where a Win64 callee looks for a double in
// argument positions 1..3.
//
//go:uintptrescapes
func (o Obj) Call(idx int, args ...uintptr) uintptr {
	vtbl := *(*unsafe.Pointer)(o.P)
	fn := *(*uintptr)(unsafe.Add(vtbl, idx*int(unsafe.Sizeof(uintptr(0)))))
	r, _, _ := syscall.SyscallN(fn, append([]uintptr{uintptr(o.P)}, args...)...)
	return r
}

// FromID rebuilds an Obj from the address it had (kept by a caller that holds a reference).
func FromID(id uintptr) Obj { return Obj{at(id)} }

// HR turns an HRESULT into an error.
func HR(r uintptr) error {
	if int32(r) < 0 {
		return fmt.Errorf("HRESULT 0x%08x", uint32(r))
	}
	return nil
}

// QI is QueryInterface with the IID as "{...}" text.
func (o Obj) QI(iid string) (Obj, error) {
	g, err := windows.GUIDFromString(iid)
	if err != nil {
		return Obj{}, err
	}
	var out unsafe.Pointer
	if err := HR(o.Call(0, uintptr(unsafe.Pointer(&g)), uintptr(unsafe.Pointer(&out)))); err != nil {
		return Obj{}, fmt.Errorf("QueryInterface %s: %w", iid, err)
	}
	return Obj{out}, nil
}

func (o Obj) Release() {
	if o.P != nil {
		o.Call(2)
	}
}

// Out calls a getter that returns one interface pointer.
func (o Obj) Out(idx int) (Obj, error) {
	var out unsafe.Pointer
	if err := HR(o.Call(idx, uintptr(unsafe.Pointer(&out)))); err != nil {
		return Obj{}, err
	}
	if out == nil {
		return Obj{}, fmt.Errorf("method %d returned no object", idx)
	}
	return Obj{out}, nil
}

// String calls a getter that returns a CoTaskMem-allocated wide string.
func (o Obj) String(idx int) (string, error) {
	var s *uint16
	if err := HR(o.Call(idx, uintptr(unsafe.Pointer(&s)))); err != nil {
		return "", err
	}
	defer windows.CoTaskMemFree(unsafe.Pointer(s))
	return windows.UTF16PtrToString(s), nil
}

// at turns a pointer-sized value that COM handed to a callback into a pointer (vet-clean).
func at(u uintptr) unsafe.Pointer { return *(*unsafe.Pointer)(unsafe.Pointer(&u)) }

// A handler is a COM object whose only method (index 3, Invoke) calls fn(a, b): every WebView2
// handler used here is Invoke(sender, args) or Invoke(HRESULT, result).
type handler struct {
	vtbl *[4]uintptr // must be the first field: this is the COM object layout
	fn   func(a, b uintptr) uintptr
	refs atomic.Int32
}

var (
	vtblOnce    sync.Once
	handlerVtbl [4]uintptr
	// ponytail: handlers are never freed (one or two per window or print job). The Go heap does
	// not move objects, and holding them here keeps the GC from collecting what WebView2 points to.
	live sync.Map
)

func initVtbl() {
	self := func(this uintptr) *handler { return (*handler)(at(this)) }
	handlerVtbl = [4]uintptr{
		// QueryInterface: every handler is only ever asked for its own interface or IUnknown.
		windows.NewCallback(func(this, riid, ppv uintptr) uintptr {
			if ppv == 0 {
				return 0x80004003 // E_POINTER
			}
			*(*uintptr)(at(ppv)) = this
			self(this).refs.Add(1)
			return 0
		}),
		windows.NewCallback(func(this uintptr) uintptr { return uintptr(self(this).refs.Add(1)) }),
		windows.NewCallback(func(this uintptr) uintptr { return uintptr(self(this).refs.Add(-1)) }),
		windows.NewCallback(func(this, a, b uintptr) uintptr { return self(this).fn(a, b) }),
	}
}

// NewHandler makes a COM event/completion handler. fn must not panic (wrap with recover).
func NewHandler(fn func(a, b uintptr) uintptr) Obj {
	vtblOnce.Do(initVtbl)
	h := &handler{vtbl: &handlerVtbl, fn: fn}
	h.refs.Store(1)
	live.Store(h, struct{}{})
	return Obj{unsafe.Pointer(h)}
}

// Indexes, counted with the inherited methods (see doc.go).
const (
	wvAddNavigationStarting = 7  // ICoreWebView2
	wvAddNewWindowRequested = 44 // ICoreWebView2
	argsGetURI              = 3  // Navigation-/NewWindowRequestedEventArgs
	navPutCancel            = 8  // NavigationStartingEventArgs
	newWinPutHandled        = 6  // NewWindowRequestedEventArgs
)

// Guard hooks NavigationStarting and NewWindowRequested of wv, on the UI thread of its owner.
// decide(uri, newWindow) says whether the load may proceed; a new window is refused whatever
// decide says (it is still called, so a link can be handed to the system browser). Anything that
// goes wrong inside the handlers (error, panic) refuses the navigation.
// Frames inside the page are not covered (FrameNavigationStarting): the app has none.
func Guard(wv Obj, decide func(uri string, newWindow bool) bool) error {
	ask := func(args Obj, newWindow bool) (allow bool) {
		defer func() {
			if recover() != nil {
				allow = false
			}
		}()
		uri, err := args.String(argsGetURI)
		return err == nil && decide(uri, newWindow)
	}
	nav := NewHandler(func(_, a uintptr) uintptr {
		args := Obj{at(a)}
		cancel := uintptr(1)
		if ask(args, false) {
			cancel = 0
		}
		args.Call(navPutCancel, cancel)
		return 0
	})
	win := NewHandler(func(_, a uintptr) uintptr {
		args := Obj{at(a)}
		ask(args, true)
		args.Call(newWinPutHandled, 1) // handled: WebView2 opens nothing
		return 0
	})
	var tok int64
	if err := HR(wv.Call(wvAddNavigationStarting, uintptr(nav.P), uintptr(unsafe.Pointer(&tok)))); err != nil {
		return fmt.Errorf("add_NavigationStarting: %w", err)
	}
	if err := HR(wv.Call(wvAddNewWindowRequested, uintptr(win.P), uintptr(unsafe.Pointer(&tok)))); err != nil {
		return fmt.Errorf("add_NewWindowRequested: %w", err)
	}
	return nil
}

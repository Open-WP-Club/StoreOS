package main

import "time"

type guardAct int

const (
	guardNone guardAct = iota
	guardInstall
	guardFatal
)

// guardTracker decides what to do with a window's current web view. id identifies the view
// instance (its COM/GObject pointer); 0 = there is none yet (or it is gone). A view that is not
// the one we guarded (first view, or WebView2 rebuilt after a browser-process crash) must be
// guarded again; no guarded view for longer than deadline is fatal.
type guardTracker struct {
	guarded uintptr
	since   time.Time // when the window last had no guarded view
}

func (t *guardTracker) step(id uintptr, now time.Time, deadline time.Duration) guardAct {
	if id != 0 && id == t.guarded {
		t.since = time.Time{}
		return guardNone
	}
	if id != 0 {
		return guardInstall
	}
	if t.since.IsZero() {
		t.since = now
	}
	if now.Sub(t.since) > deadline {
		return guardFatal
	}
	return guardNone
}

// installed records a successful install of view id.
func (t *guardTracker) installed(id uintptr) { t.guarded, t.since = id, time.Time{} }

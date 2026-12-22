package main

import "time"

type guardAct int

const (
	guardNone guardAct = iota
	guardInstall
	guardFatal
)

// guardTracker decides what to do with a window's current web view. id identifies the view
// instance (its COM/GObject pointer); 0 = there is none (yet, or any more). The caller keeps a
// reference to the guarded view (retain/release), so its address cannot be reused by a different
// view between two checks: a view that is not the one we guarded (first view, or one WebView2
// rebuilt after a crash) is guarded again. Once the view is gone the guard is forgotten, so the
// same address coming back later is guarded again too. No guarded view for longer than deadline
// is fatal.
type guardTracker struct {
	guarded uintptr
	since   time.Time // when the window last had no guarded view
}

// step returns the action and a view whose reference the caller must now release (0: none).
func (t *guardTracker) step(id uintptr, now time.Time, deadline time.Duration) (act guardAct, drop uintptr) {
	if id != 0 && id == t.guarded {
		t.since = time.Time{}
		return guardNone, 0
	}
	if id != 0 {
		return guardInstall, 0
	}
	drop, t.guarded = t.guarded, 0 // the view is gone
	if t.since.IsZero() {
		t.since = now
	}
	if now.Sub(t.since) > deadline {
		return guardFatal, drop
	}
	return guardNone, drop
}

// installed records a successful install of view id and returns the previously guarded view
// (0: none) whose reference the caller must release.
func (t *guardTracker) installed(id uintptr) (old uintptr) {
	old, t.guarded, t.since = t.guarded, id, time.Time{}
	return old
}

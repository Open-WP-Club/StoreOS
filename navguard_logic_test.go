package main

import (
	"testing"
	"time"
)

func TestGuardTracker(t *testing.T) {
	d := 15 * time.Second
	t0 := time.Unix(1000, 0)
	var g guardTracker
	g.since = t0 // window creation
	if g.step(0, t0.Add(time.Second), d) != guardNone {
		t.Fatal("no view yet, within deadline")
	}
	if g.step(0, t0.Add(20*time.Second), d) != guardFatal {
		t.Fatal("no guarded view past the deadline must be fatal")
	}
	if g.step(7, t0, d) != guardInstall {
		t.Fatal("first view must be guarded")
	}
	g.installed(7)
	if g.step(7, t0, d) != guardNone {
		t.Fatal("same view: nothing to do")
	}
	// WebView2 rebuilt: a new instance is not the guarded one.
	if g.step(9, t0, d) != guardInstall {
		t.Fatal("replaced view must be guarded again")
	}
	// Failed install is the caller's fatal; if the view vanishes the deadline restarts.
	g.installed(9)
	if g.step(0, t0, d) != guardNone || g.step(0, t0.Add(10*time.Second), d) != guardNone {
		t.Fatal("view gone, within deadline")
	}
	if g.step(0, t0.Add(16*time.Second), d) != guardFatal {
		t.Fatal("view gone past the deadline must be fatal")
	}
	g.installed(9)
	if g.step(0, t0.Add(40*time.Second), d) != guardNone {
		t.Fatal("deadline must re-arm after a successful install")
	}
	if g.step(11, t0, d) != guardInstall {
		t.Fatal("a view that comes back as a new instance is guarded")
	}
}

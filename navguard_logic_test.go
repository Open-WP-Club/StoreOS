package main

import (
	"testing"
	"time"
)

// fakeViews counts references like the real retain/release hooks do.
type fakeViews map[uintptr]int

// run drives the tracker like guardEachWindow does for one check.
func run(t *testing.T, g *guardTracker, refs fakeViews, id uintptr, now time.Time) guardAct {
	t.Helper()
	act, drop := g.step(id, now, 15*time.Second)
	if drop != 0 {
		refs[drop]--
	}
	if act == guardInstall {
		refs[id]++
		if old := g.installed(id); old != 0 {
			refs[old]--
		}
	}
	return act
}

func TestGuardTracker(t *testing.T) {
	t0 := time.Unix(1000, 0)
	g := guardTracker{since: t0}
	refs := fakeViews{}
	if run(t, &g, refs, 0, t0.Add(time.Second)) != guardNone {
		t.Fatal("no view yet, within deadline")
	}
	if run(t, &g, refs, 0, t0.Add(20*time.Second)) != guardFatal {
		t.Fatal("no guarded view past the deadline is fatal")
	}
	if run(t, &g, refs, 7, t0) != guardInstall || refs[7] != 1 {
		t.Fatal("first view is guarded and retained")
	}
	if run(t, &g, refs, 7, t0) != guardNone {
		t.Fatal("same view: nothing to do")
	}
}

func TestGuardTrackerRebuild(t *testing.T) {
	t0 := time.Unix(1000, 0)
	g := guardTracker{since: t0}
	refs := fakeViews{}
	run(t, &g, refs, 7, t0)
	// Rebuilt between two checks: the held reference keeps 7 from being reused, so the new view
	// has another address and is guarded; the old one is released.
	if run(t, &g, refs, 9, t0) != guardInstall || refs[9] != 1 || refs[7] != 0 {
		t.Fatalf("replaced view must be guarded and the old one released: %v", refs)
	}
}

func TestGuardTrackerSameAddressAfterGap(t *testing.T) {
	t0 := time.Unix(1000, 0)
	g := guardTracker{since: t0}
	refs := fakeViews{}
	run(t, &g, refs, 7, t0)
	// The view vanished (id 0): the guard is forgotten, so a view that comes back at the same
	// address is guarded again, and the deadline counts from the moment it vanished.
	if run(t, &g, refs, 0, t0.Add(time.Second)) != guardNone || refs[7] != 0 {
		t.Fatalf("view gone: reference released, within deadline: %v", refs)
	}
	if run(t, &g, refs, 0, t0.Add(10*time.Second)) != guardNone {
		t.Fatal("still within the deadline")
	}
	if run(t, &g, refs, 7, t0.Add(11*time.Second)) != guardInstall || refs[7] != 1 {
		t.Fatal("same address after a gap must be guarded again")
	}
	// ...and the deadline restarts once guarded.
	run(t, &g, refs, 0, t0.Add(100*time.Second))
	if run(t, &g, refs, 0, t0.Add(110*time.Second)) != guardNone {
		t.Fatal("deadline restarts from the last time the view vanished")
	}
	if run(t, &g, refs, 0, t0.Add(116*time.Second)) != guardFatal {
		t.Fatal("gone past the deadline is fatal")
	}
}

func TestGuardTrackerZeroThenNew(t *testing.T) {
	t0 := time.Unix(1000, 0)
	g := guardTracker{since: t0}
	refs := fakeViews{}
	run(t, &g, refs, 7, t0)
	run(t, &g, refs, 0, t0.Add(time.Second))
	if run(t, &g, refs, 9, t0.Add(2*time.Second)) != guardInstall || refs[9] != 1 || refs[7] != 0 {
		t.Fatalf("zero then a new id: guarded, no leaked references: %v", refs)
	}
}

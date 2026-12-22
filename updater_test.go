package main

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/updater"
)

// fakeEngine stands in for *updater.Updater: no network, nothing on disk.
type fakeEngine struct {
	release                     *updater.Release
	checkErr, dlErr, restartErr error
	checks, downloads, restarts int
	hang                        bool
}

func (f *fakeEngine) Check(ctx context.Context) (*updater.Release, error) {
	f.checks++
	if f.hang {
		<-ctx.Done()
		return nil, ctx.Err()
	}
	return f.release, f.checkErr
}
func (f *fakeEngine) DownloadAndInstall(ctx context.Context) error {
	f.downloads++
	if f.hang {
		<-ctx.Done()
		return ctx.Err()
	}
	return f.dlErr
}
func (f *fakeEngine) Restart(ctx context.Context) error {
	f.restarts++
	if f.hang {
		<-ctx.Done()
		return ctx.Err()
	}
	return f.restartErr
}

func newTestService(e updateEngine) (*updateService, *[]UpdateState) {
	var seen []UpdateState
	s := newUpdateService(e, "1.0.0", func(u UpdateState) { seen = append(seen, u) })
	s.run = func(f func()) { f() }
	return s, &seen
}

func withDigest(v string) *updater.Release {
	return &updater.Release{Version: v, Verification: &updater.Verification{DigestAlgo: "sha256", Digest: []byte{1}}}
}

func TestDisabledDoesNothing(t *testing.T) {
	s, seen := newTestService(nil)
	if s.get().Status != "disabled" {
		t.Fatalf("status %q", s.get().Status)
	}
	s.check()
	s.download()
	s.install()
	if s.get().Status != "disabled" || len(*seen) != 0 {
		t.Fatalf("state %v events %v", s.get(), *seen)
	}
}

func TestDisabledByEnv(t *testing.T) {
	t.Setenv("STOREOS_DISABLE_UPDATER", "1")
	if !updaterDisabled() {
		t.Fatal("env must disable")
	}
	if packaged {
		t.Setenv("STOREOS_DISABLE_UPDATER", "")
		if updaterDisabled() {
			t.Fatal("packaged build without env must be enabled")
		}
	} else if !updaterDisabled() {
		t.Fatal("non-packaged build must be disabled")
	}
}

func TestDownloadAndInstallRequireTheRightState(t *testing.T) {
	f := &fakeEngine{release: withDigest("1.1.0")}
	s, _ := newTestService(f)
	s.download() // idle
	s.install()  // idle
	if f.downloads != 0 || f.restarts != 0 || s.get().Status != "idle" {
		t.Fatalf("acted from idle: %+v %v", f, s.get())
	}
	s.check()
	if s.get().Status != "available" || s.get().Version != "1.1.0" || f.downloads != 0 {
		t.Fatalf("after check %v downloads %d", s.get(), f.downloads)
	}
	s.install() // available, not downloaded
	if f.restarts != 0 {
		t.Fatal("installed before download")
	}
	s.download()
	if s.get().Status != "downloaded" || f.downloads != 1 {
		t.Fatalf("after download %v", s.get())
	}
	s.download() // already downloaded
	s.check()    // would drop the staged update
	if f.downloads != 1 || f.checks != 1 || s.get().Status != "downloaded" {
		t.Fatalf("repeat acted: %+v %v", f, s.get())
	}
	s.install()
	s.install()
	if f.restarts != 1 {
		t.Fatalf("restarts %d", f.restarts)
	}
}

func TestCheckOutcomes(t *testing.T) {
	cases := []struct {
		name   string
		engine *fakeEngine
		want   string
	}{
		{"up to date", &fakeEngine{}, "up-to-date"},
		{"error", &fakeEngine{checkErr: errors.New("offline")}, "error"},
		{"no checksum is refused", &fakeEngine{release: &updater.Release{Version: "2.0.0"}}, "error"},
	}
	for _, c := range cases {
		s, _ := newTestService(c.engine)
		s.check()
		if got := s.get(); got.Status != c.want || got.CurrentVersion != "1.0.0" {
			t.Errorf("%s: %+v", c.name, got)
		}
	}
}

func TestFailedDownloadAndRestart(t *testing.T) {
	f := &fakeEngine{release: withDigest("1.1.0"), dlErr: errors.New("digest mismatch")}
	s, _ := newTestService(f)
	s.check()
	s.download()
	if s.get().Status != "error" || s.get().Error == "" {
		t.Fatalf("%v", s.get())
	}
	s.download() // error is not "available"
	if f.downloads != 1 {
		t.Fatal("retried a failed download without a new check")
	}

	f = &fakeEngine{release: withDigest("1.1.0"), restartErr: errors.New("helper")}
	s, _ = newTestService(f)
	s.check()
	s.download()
	s.install()
	if s.get().Status != "error" {
		t.Fatalf("%v", s.get())
	}
}

func TestProgressOnlyWhileDownloading(t *testing.T) {
	s, seen := newTestService(&fakeEngine{release: withDigest("1.1.0")})
	s.progress(updater.Progress{Written: 5, Total: 10})
	if len(*seen) != 0 {
		t.Fatal("progress outside a download")
	}
	s.check()
	s.state.Status = "downloading"
	s.progress(updater.Progress{Written: 5, Total: 10})
	if s.get().Percent != 50 {
		t.Fatalf("%v", s.get())
	}
}

func TestHungRequestsTimeOutAndCanBeRetried(t *testing.T) {
	f := &fakeEngine{hang: true}
	s, _ := newTestService(f)
	s.checkTimeout, s.downloadTimeout = 10*time.Millisecond, 10*time.Millisecond
	s.check()
	if s.get().Status != "error" {
		t.Fatalf("hung check: %v", s.get())
	}
	f.hang, f.release = false, withDigest("1.1.0")
	s.check() // retry from the error state
	if s.get().Status != "available" {
		t.Fatalf("retry: %v", s.get())
	}
	f.hang = true
	s.download()
	if s.get().Status != "error" {
		t.Fatalf("hung download: %v", s.get())
	}
	f.hang = false
	s.check()
	if s.get().Status != "available" {
		t.Fatalf("retry after download: %v", s.get())
	}
}

func TestLateProgressAfterDownloadedIsDropped(t *testing.T) {
	s, seen := newTestService(&fakeEngine{release: withDigest("1.1.0")})
	s.check()
	s.download()
	n := len(*seen)
	s.progress(updater.Progress{Written: 9, Total: 10})
	if len(*seen) != n || s.get().Status != "downloaded" {
		t.Fatalf("%v", s.get())
	}
}

func TestHungRestartEndsInErrorAndCanBeRetried(t *testing.T) {
	f := &fakeEngine{release: withDigest("1.1.0")}
	s, _ := newTestService(f)
	s.restartTimeout = 10 * time.Millisecond
	s.check()
	s.download()
	f.hang = true
	s.install()
	if s.get().Status != "error" {
		t.Fatalf("%v", s.get())
	}
	f.hang = false
	s.check()
	s.download()
	s.install()
	if f.restarts != 2 {
		t.Fatalf("restarts %d", f.restarts)
	}
}

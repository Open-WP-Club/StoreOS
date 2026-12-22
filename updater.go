package main

import (
	"context"
	"encoding/json"
	"errors"
	"log"
	"os"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/updater"
	"github.com/wailsapp/wails/v3/pkg/updater/providers/github"
)

const (
	updaterRepo  = "Open-WP-Club/StoreOS"
	updaterEvent = "updater:status"
	// The release must publish this sidecar (sha256sum format). Without a digest for the chosen
	// asset the update is refused: Wails would otherwise install an unverified download.
	checksumAsset = "SHA256SUMS"
)

// UpdateState has the shape of UpdateState in src/types/electron.d.ts.
type UpdateState struct {
	Status         string `json:"status"`
	CurrentVersion string `json:"currentVersion"`
	Version        string `json:"version,omitempty"`
	Percent        int    `json:"percent,omitempty"`
	Error          string `json:"error,omitempty"`
}

// updateEngine is the part of *updater.Updater we use (tests substitute a fake).
type updateEngine interface {
	Check(ctx context.Context) (*updater.Release, error)
	DownloadAndInstall(ctx context.Context) error
	Restart(ctx context.Context) error
}

// updateService mirrors electron/main.js: nothing is downloaded without a download call and nothing
// is installed without an install call, both made by the page on a user click. engine == nil
// means disabled.
type updateService struct {
	engine  updateEngine
	current string
	emit    func(UpdateState)
	run     func(func()) // go func(){...}() in production; synchronous in tests

	// A hung request must end in an error state the user can retry from.
	checkTimeout, downloadTimeout, restartTimeout time.Duration

	mu         sync.Mutex
	state      UpdateState
	restarting bool
}

func newUpdateService(engine updateEngine, current string, emit func(UpdateState)) *updateService {
	s := &updateService{engine: engine, current: current, emit: emit, run: func(f func()) { go f() },
		checkTimeout: 30 * time.Second, downloadTimeout: 30 * time.Minute, restartTimeout: time.Minute}
	s.state = UpdateState{Status: "idle", CurrentVersion: current}
	if engine == nil {
		s.state.Status = "disabled"
	}
	return s
}

// updaterDisabled: non-production builds, and e2e / anyone setting STOREOS_DISABLE_UPDATER=1.
func updaterDisabled() bool { return !packaged || os.Getenv("STOREOS_DISABLE_UPDATER") == "1" }

// set replaces the state and tells the page; callers hold no lock.
func (s *updateService) set(next UpdateState) {
	next.CurrentVersion = s.current
	s.mu.Lock()
	s.state = next
	s.mu.Unlock()
	s.emit(next)
}

// transition applies next only when from(current status) holds; false means nothing happened.
func (s *updateService) transition(allowed func(string) bool, next UpdateState) bool {
	s.mu.Lock()
	if s.engine == nil || !allowed(s.state.Status) {
		s.mu.Unlock()
		return false
	}
	next.CurrentVersion = s.current
	s.state = next
	s.mu.Unlock()
	s.emit(next)
	return true
}

func (s *updateService) get() UpdateState {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state
}

func (s *updateService) fail(err error) {
	s.set(UpdateState{Status: "error", Error: err.Error()})
}

func (s *updateService) check() {
	// Not while a check/download runs, and not once an update is staged: a re-check would drop
	// the "downloaded" state although the payload is still waiting for install.
	idle := func(st string) bool { return st != "checking" && st != "downloading" && st != "downloaded" }
	if !s.transition(idle, UpdateState{Status: "checking"}) {
		return
	}
	s.run(func() {
		ctx, cancel := context.WithTimeout(context.Background(), s.checkTimeout)
		defer cancel()
		rel, err := s.engine.Check(ctx)
		switch {
		case err != nil:
			s.fail(err)
		case rel == nil:
			s.set(UpdateState{Status: "up-to-date"})
		case rel.Verification == nil || len(rel.Verification.Digest) == 0:
			s.fail(errors.New("update " + rel.Version + " has no checksum, refusing to offer it"))
		default:
			s.set(UpdateState{Status: "available", Version: rel.Version})
		}
	})
}

func (s *updateService) download() {
	version := s.get().Version
	if !s.transition(func(st string) bool { return st == "available" }, UpdateState{Status: "downloading", Version: version}) {
		return
	}
	s.run(func() {
		ctx, cancel := context.WithTimeout(context.Background(), s.downloadTimeout)
		defer cancel()
		if err := s.engine.DownloadAndInstall(ctx); err != nil {
			s.fail(err)
			return
		}
		s.set(UpdateState{Status: "downloaded", Version: version})
	})
}

func (s *updateService) install() {
	s.mu.Lock()
	ok := s.engine != nil && s.state.Status == "downloaded" && !s.restarting
	s.restarting = ok // one Restart only: a second click must not turn into an error
	s.mu.Unlock()
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), s.restartTimeout)
	defer cancel()
	if err := s.engine.Restart(ctx); err != nil {
		s.mu.Lock()
		s.restarting = false
		s.mu.Unlock()
		s.fail(err)
	}
}

// progress is fed by the download-progress event; ignored outside a download.
func (s *updateService) progress(p updater.Progress) {
	if p.Total <= 0 {
		return
	}
	s.mu.Lock()
	if s.state.Status != "downloading" {
		s.mu.Unlock()
		return
	}
	s.state.Percent = int(p.Written * 100 / p.Total)
	s.emit(s.state) // under the lock: a late event cannot land after "downloaded"
	s.mu.Unlock()
}

func appVersion() string {
	var pkg struct {
		Version string `json:"version"`
	}
	if err := json.Unmarshal(packageJSON, &pkg); err != nil {
		log.Fatal(err)
	}
	return pkg.Version
}

// Bound methods. Arguments: none, so nothing from the page to validate.
func (a *App) UpdaterGetState() UpdateState {
	if a.updates == nil {
		return UpdateState{Status: "disabled", CurrentVersion: appVersion()}
	}
	return a.updates.get()
}
func (a *App) UpdaterCheck() {
	if a.updates != nil {
		a.updates.check()
	}
}
func (a *App) UpdaterDownload() {
	if a.updates != nil {
		a.updates.download()
	}
}
func (a *App) UpdaterInstall() {
	if a.updates != nil {
		a.updates.install()
	}
}

// startUpdater wires the GitHub Releases provider. Like Electron it checks once at startup (a
// check only reads release metadata) and never downloads on its own.
func startUpdater(app *application.App, a *App) {
	current := appVersion()
	emit := func(s UpdateState) { app.Event.Emit(updaterEvent, s) }
	var engine updateEngine
	if !updaterDisabled() {
		provider, err := github.New(github.Config{Repository: updaterRepo, ChecksumAsset: checksumAsset})
		if err == nil {
			err = app.Updater.Init(updater.Config{CurrentVersion: current, Providers: []updater.Provider{provider}})
		}
		if err != nil {
			log.Printf("updater unavailable: %v", err)
		} else {
			engine = app.Updater
		}
	}
	a.updates = newUpdateService(engine, current, emit)
	if engine == nil {
		return
	}
	app.Event.On(updater.EventDownloadProgress, func(e *application.CustomEvent) {
		if p, ok := e.Data.(updater.Progress); ok {
			a.updates.progress(p)
		}
	})
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
		a.updates.check()
	})
}

//go:build windows || (linux && cgo && !purego)

package main

import (
	"log"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// guardEachWindow keeps a native navigation guard on every Wails window. Wails v3.1.0 has no
// navigation hook and creates (and on Windows may rebuild) the web view itself, so each window is
// re-checked on its events and once a second: probe reports the identity of the current web view
// (0 = none), install guards it. A view that is not the one already guarded is guarded again; a
// failed install, or no guarded view for guardDeadline, stops the app (never run unguarded).
// Both run on the UI thread (application.InvokeSync).
//
// UNTESTED on Windows and Linux (no way to run them from the macOS dev machine); the decision logic
// is guardTracker (tested).
func guardEachWindow(triggers []events.WindowEventType,
	probe func(w application.Window) (uintptr, error), install func(w application.Window) error) {
	const guardDeadline = 15 * time.Second
	app := application.Get()
	app.Window.OnCreate(func(w application.Window) {
		var mu sync.Mutex
		tracker := guardTracker{since: time.Now()}
		check := func() {
			mu.Lock()
			defer mu.Unlock()
			application.InvokeSync(func() {
				id, err := probe(w)
				if err != nil {
					log.Fatalf("StoreOS: navigation guard: %v", err)
				}
				switch tracker.step(id, time.Now(), guardDeadline) {
				case guardInstall:
					if err := install(w); err != nil {
						log.Fatalf("StoreOS: could not install the navigation guard: %v", err)
					}
					tracker.installed(id)
				case guardFatal:
					log.Fatal("StoreOS: navigation guard missing; refusing to run unguarded")
				}
			})
		}
		for _, ev := range triggers {
			w.OnWindowEvent(ev, func(*application.WindowEvent) { check() })
		}
		go func() {
			for range time.Tick(time.Second) {
				if _, open := app.Window.GetByID(w.ID()); !open {
					return
				}
				check()
			}
		}()
	})
}

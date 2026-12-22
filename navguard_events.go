//go:build windows || (linux && cgo && !purego)

package main

import (
	"log"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// guardEachWindow installs a native navigation guard on every Wails window. Wails v3.1.0 has no
// navigation hook and creates the web view inside Run(), so the guard is attached from window
// events: attach is retried on each trigger until it reports done. A definitive error, or a
// window that still has no guard after guardDeadline, stops the app: never run unguarded.
// attach runs on the UI thread (application.InvokeSync).
//
// UNTESTED on Windows and Linux (no way to run them from the macOS dev machine).
func guardEachWindow(triggers []events.WindowEventType, attach func(w application.Window) (done bool, err error)) {
	const guardDeadline = 15 * time.Second
	app := application.Get()
	app.Window.OnCreate(func(w application.Window) {
		var mu sync.Mutex
		guarded := false
		try := func(*application.WindowEvent) {
			mu.Lock()
			defer mu.Unlock()
			if guarded {
				return
			}
			var done bool
			var err error
			application.InvokeSync(func() { done, err = attach(w) })
			if err != nil {
				log.Fatalf("StoreOS: could not install the navigation guard: %v", err)
			}
			guarded = done
		}
		for _, ev := range triggers {
			w.OnWindowEvent(ev, try)
		}
		time.AfterFunc(guardDeadline, func() {
			mu.Lock()
			defer mu.Unlock()
			if _, open := app.Window.GetByID(w.ID()); open && !guarded {
				log.Fatal("StoreOS: navigation guard was not installed in time; refusing to run unguarded")
			}
		})
	})
}

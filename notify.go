package main

import (
	"context"
	"log"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf16"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
	"github.com/wailsapp/wails/v3/pkg/services/notifications"
)

const maxNoticeText = 500

// In-app paths only ("/orders/1"), never URLs; "//" is refused separately.
var routePattern = regexp.MustCompile(`^/[\w\-./?=&%#]*$`)

type notice struct{ title, body, route string }

// sanitizeNotification validates the notification payload from the page.
func sanitizeNotification(payload any) (notice, bool) {
	p, _ := payload.(map[string]any)
	title, titleOK := p["title"].(string)
	body, bodyOK := p["body"].(string)
	// JS string length is in UTF-16 units.
	length := func(s string) int { return len(utf16.Encode([]rune(s))) }
	if !titleOK || !bodyOK || title == "" || length(title) > maxNoticeText || length(body) > maxNoticeText {
		return notice{}, false
	}
	n := notice{title: title, body: body}
	if raw, present := p["route"]; present {
		route, ok := raw.(string)
		if !ok || strings.HasPrefix(route, "//") || !routePattern.MatchString(route) {
			return notice{}, false
		}
		n.route = route
	}
	return n, true
}

// wpAdminURL accepts the rule of the old Electron open-wp-admin handler: https, or http on localhost.
func wpAdminURL(raw string) (string, bool) {
	u, err := url.Parse(raw)
	if err != nil {
		return "", false
	}
	local := u.Scheme == "http" && strings.EqualFold(u.Hostname(), "localhost")
	return u.String(), local || allowedExternal(raw)
}

// OpenWpAdmin opens WP Admin in the system browser: the navigation guard blocks remote pages.
func (a *App) OpenWpAdmin(raw string) bool {
	link, ok := wpAdminURL(raw)
	return ok && application.Get().Browser.OpenURL(link) == nil
}

// ShowNotification silently drops bad payloads.
func (a *App) ShowNotification(payload any) {
	n, ok := sanitizeNotification(payload)
	service := a.notifier.Load()
	if !ok || service == nil {
		return
	}
	// Prompts the first time only, and blocks until the user answers.
	if granted, err := service.RequestNotificationAuthorization(); err != nil || !granted {
		log.Printf("notification not allowed: %v", err)
		return
	}
	options := notifications.NotificationOptions{
		ID:    strconv.FormatInt(time.Now().UnixNano(), 10),
		Title: n.title,
		Body:  n.body,
	}
	if n.route != "" {
		options.Data = map[string]any{"route": n.route}
	}
	if err := service.SendNotification(options); err != nil {
		log.Printf("notification failed: %v", err)
	}
}

// startNotifications is not a registered Wails service: that would expose the whole notification
// API to the page and abort startup when unavailable (`go run` has no bundle identifier).
func startNotifications(app *application.App, a *App) {
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted, func(*application.ApplicationEvent) {
		service := notifications.New()
		service.OnNotificationResponse(func(result notifications.NotificationResult) {
			if result.Error != nil || result.Response.ActionIdentifier != notifications.DefaultActionIdentifier {
				return
			}
			windows := app.Window.GetAll()
			if len(windows) == 0 {
				return
			}
			windows[0].Show()
			windows[0].Focus()
			if route, ok := result.Response.UserInfo["route"].(string); ok {
				app.Event.Emit("notification-clicked", map[string]string{"route": route})
			}
		})
		if err := service.ServiceStartup(context.Background(), application.ServiceOptions{}); err != nil {
			log.Printf("notifications unavailable: %v", err)
			return
		}
		a.notifier.Store(service)
	})
}

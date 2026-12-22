// UNTESTED: written without a Linux machine. CI compiles it; nobody has run it.
#include <gtk/gtk.h>
#if GTK_CHECK_VERSION(4, 0, 0)
#include <webkit/webkit.h>
#else
#include <webkit2/webkit2.h>
#endif
#include "_cgo_export.h"

// Only the app's own pages load. Every navigation and new-window request is offered to Go
// (storeosNavDecide: true = app origin); a refused https link is opened in the system browser there.
static gboolean on_decide_policy(WebKitWebView *wv, WebKitPolicyDecision *decision,
                                 WebKitPolicyDecisionType type, gpointer data) {
  (void)wv; (void)data;
  if (type != WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION &&
      type != WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION)
    return FALSE;  // response decisions (mime type): WebKit's default
  WebKitNavigationAction *action =
      webkit_navigation_policy_decision_get_navigation_action(WEBKIT_NAVIGATION_POLICY_DECISION(decision));
  WebKitURIRequest *req = action ? webkit_navigation_action_get_request(action) : NULL;
  const char *uri = req ? webkit_uri_request_get_uri(req) : NULL;
  int allowed = uri ? storeosNavDecide((char *)uri) : 0;
  // A new window is never allowed, not even to the app's own origin.
  if (allowed && type == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION)
    webkit_policy_decision_use(decision);
  else
    webkit_policy_decision_ignore(decision);
  return TRUE;
}

// window.open / target=_blank must never produce a second view.
static GtkWidget *on_create(WebKitWebView *wv, WebKitNavigationAction *action, gpointer data) {
  (void)wv; (void)action; (void)data;
  return NULL;
}

static GtkWidget *find_webview(GtkWidget *w) {
  if (WEBKIT_IS_WEB_VIEW(w)) return w;
#if GTK_CHECK_VERSION(4, 0, 0)
  for (GtkWidget *c = gtk_widget_get_first_child(w); c; c = gtk_widget_get_next_sibling(c)) {
    GtkWidget *r = find_webview(c);
    if (r) return r;
  }
#else
  if (GTK_IS_CONTAINER(w)) {
    GList *kids = gtk_container_get_children(GTK_CONTAINER(w));
    GtkWidget *r = NULL;
    for (GList *l = kids; l && !r; l = l->next) r = find_webview(GTK_WIDGET(l->data));
    g_list_free(kids);
    return r;
  }
#endif
  return NULL;
}

// Runs on the GTK thread. Idempotent: a web view that already has the guard is left alone.
int storeosGuardWindow(void *gtkWindow) {
  if (!GTK_IS_WIDGET(gtkWindow)) return 2;
  GtkWidget *wv = find_webview(GTK_WIDGET(gtkWindow));
  if (!wv) return 1;
  if (g_object_get_data(G_OBJECT(wv), "storeos-guard")) return 0;
  gulong a = g_signal_connect(wv, "decide-policy", G_CALLBACK(on_decide_policy), NULL);
  gulong b = g_signal_connect(wv, "create", G_CALLBACK(on_create), NULL);
  if (!a || !b) return 2;
  g_object_set_data(G_OBJECT(wv), "storeos-guard", GINT_TO_POINTER(1));
  return 0;
}

void *storeosWebView(void *gtkWindow) {
  return GTK_IS_WIDGET(gtkWindow) ? find_webview(GTK_WIDGET(gtkWindow)) : NULL;
}

void storeosRef(uintptr_t obj) { g_object_ref((gpointer)obj); }
void storeosUnref(uintptr_t obj) { g_object_unref((gpointer)obj); }

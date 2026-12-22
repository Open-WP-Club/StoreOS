// UNTESTED: written without a Linux machine; the first compile happens in CI.
#include <gtk/gtk.h>
#if GTK_CHECK_VERSION(4, 0, 0)
#include <webkit/webkit.h>
#else
#include <webkit2/webkit2.h>
#endif
#include <math.h>
#include <string.h>
#include "_cgo_export.h"

// One print job. Everything but storeosPrint runs on the GLib main thread (the one Wails runs its
// GTK loop on). Two references: the waiting Go caller and the main-thread side (until finish()).
typedef struct {
  gint refs;
  unsigned long id;
  char *html;
  char *printer;  // NULL: GTK print dialog
  double load_seconds, limit_seconds;
  GtkWidget *host;  // a window that is never shown
  WebKitWebView *wv;
  WebKitPrintOperation *op;
  gboolean navigated, started, finished;
  char *error;  // set by "failed", reported at "finished"
  guint load_timer, watchdog;
  GMutex mu;
  GCond cond;
  gboolean done;
  gint abandoned;  // the caller gave up before the job ran
  char *result;  // NULL = printed
} Job;

static void job_unref(Job *j) {
  if (!g_atomic_int_dec_and_test(&j->refs)) return;
  g_free(j->html); g_free(j->printer); g_free(j->error); g_free(j->result);
  g_mutex_clear(&j->mu); g_cond_clear(&j->cond);
  g_free(j);
}

// Ends the job exactly once: tears the view down, tells the waiting caller, drops the main-thread ref.
static void finish(Job *j, const char *err) {
  if (j->finished) return;
  j->finished = TRUE;
  if (j->load_timer) g_source_remove(j->load_timer);
  if (j->watchdog) g_source_remove(j->watchdog);
  j->load_timer = j->watchdog = 0;
  if (j->wv) g_signal_handlers_disconnect_by_data(j->wv, j);
  if (j->op) g_signal_handlers_disconnect_by_data(j->op, j);
  if (j->op) { g_object_unref(j->op); j->op = NULL; }
  if (j->host) {
#if GTK_CHECK_VERSION(4, 0, 0)
    gtk_window_destroy(GTK_WINDOW(j->host));
#else
    gtk_widget_destroy(j->host);
#endif
    j->host = NULL; j->wv = NULL;
  }
  g_mutex_lock(&j->mu);
  j->result = err ? g_strdup(err) : NULL;
  j->done = TRUE;
  g_cond_signal(&j->cond);
  g_mutex_unlock(&j->mu);
  job_unref(j);
}

// Only the initial load; every later navigation (link, redirect, meta refresh) is refused.
static gboolean on_decide_policy(WebKitWebView *wv, WebKitPolicyDecision *d, WebKitPolicyDecisionType t, gpointer data) {
  Job *j = data;
  (void)wv;
  if (t != WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION && t != WEBKIT_POLICY_DECISION_TYPE_NEW_WINDOW_ACTION)
    return FALSE;
  WebKitNavigationAction *a = webkit_navigation_policy_decision_get_navigation_action(WEBKIT_NAVIGATION_POLICY_DECISION(d));
  WebKitURIRequest *req = a ? webkit_navigation_action_get_request(a) : NULL;
  const char *uri = req ? webkit_uri_request_get_uri(req) : NULL;
  if (t == WEBKIT_POLICY_DECISION_TYPE_NAVIGATION_ACTION && !j->navigated && uri && strcmp(uri, "about:blank") == 0) {
    j->navigated = TRUE;
    webkit_policy_decision_use(d);
  } else {
    webkit_policy_decision_ignore(d);
  }
  return TRUE;
}

static GtkWidget *on_create(WebKitWebView *wv, WebKitNavigationAction *a, gpointer data) {
  (void)wv; (void)a; (void)data;
  return NULL;  // no new windows
}

static void on_failed(WebKitPrintOperation *op, GError *error, gpointer data) {
  Job *j = data;
  (void)op; (void)error;
  if (!j->error) j->error = g_strdup("print failed");
}

static void on_finished(WebKitPrintOperation *op, gpointer data) {
  Job *j = data;
  (void)op;
  finish(j, j->error);
}

static GtkWindow *dialog_parent(void) {
  GApplication *app = g_application_get_default();
  return (app && GTK_IS_APPLICATION(app)) ? gtk_application_get_active_window(GTK_APPLICATION(app)) : NULL;
}

static void do_print(Job *j, double contentPx) {
  double w, h; int landscape;
  storeosPaper(j->id, contentPx, &w, &h, &landscape);
  GtkPageSetup *setup = gtk_page_setup_new();
  GtkPaperSize *size = gtk_paper_size_new_custom("storeos", "storeos", w, h, GTK_UNIT_MM);
  gtk_page_setup_set_paper_size(setup, size);
  gtk_paper_size_free(size);
  gtk_page_setup_set_top_margin(setup, 0, GTK_UNIT_MM);
  gtk_page_setup_set_bottom_margin(setup, 0, GTK_UNIT_MM);
  gtk_page_setup_set_left_margin(setup, 0, GTK_UNIT_MM);
  gtk_page_setup_set_right_margin(setup, 0, GTK_UNIT_MM);
  gtk_page_setup_set_orientation(setup, landscape ? GTK_PAGE_ORIENTATION_LANDSCAPE : GTK_PAGE_ORIENTATION_PORTRAIT);
  GtkPrintSettings *settings = gtk_print_settings_new();
  if (j->printer) gtk_print_settings_set_printer(settings, j->printer);

  j->op = webkit_print_operation_new(j->wv);
  webkit_print_operation_set_page_setup(j->op, setup);
  webkit_print_operation_set_print_settings(j->op, settings);
  g_object_unref(setup);
  g_object_unref(settings);
  g_signal_connect(j->op, "failed", G_CALLBACK(on_failed), j);
  g_signal_connect(j->op, "finished", G_CALLBACK(on_finished), j);
  if (j->printer) {
    webkit_print_operation_print(j->op);  // silent, to the named printer; "finished" ends the job
    return;
  }
  GtkWindow *parent = dialog_parent();
  if (!parent) { finish(j, "no window to show the print dialog on"); return; }
  // Blocks in a nested loop until the dialog closes; on Print the operation then runs to "finished".
  if (webkit_print_operation_run_dialog(j->op, parent) == WEBKIT_PRINT_OPERATION_RESPONSE_CANCEL)
    finish(j, "cancelled");
}

static void on_height(GObject *src, GAsyncResult *res, gpointer data) {
  Job *j = data;
  double px = 800;  // if the page cannot tell
  if (!j->finished) {
    GError *err = NULL;
    JSCValue *v = webkit_web_view_evaluate_javascript_finish(WEBKIT_WEB_VIEW(src), res, &err);
    if (v) { if (jsc_value_is_number(v)) px = jsc_value_to_double(v); g_object_unref(v); }
    if (err) g_error_free(err);
    do_print(j, px);
  }
  job_unref(j);  // the ref taken in start_print
}

// Loaded (or load_seconds passed, or the load failed): print. Once.
static void start_print(Job *j) {
  if (j->started || j->finished) return;
  j->started = TRUE;
  if (j->load_timer) { g_source_remove(j->load_timer); j->load_timer = 0; }
  // The page's own scripts are off; this call from the app still runs.
  const char *js = "Math.ceil(document.body.getBoundingClientRect().bottom + parseFloat(getComputedStyle(document.body).marginBottom))";
  g_atomic_int_inc(&j->refs);
  webkit_web_view_evaluate_javascript(j->wv, js, -1, NULL, NULL, NULL, on_height, j);
}

static gboolean on_load_timeout(gpointer data) {
  Job *j = data;
  j->load_timer = 0;
  start_print(j);
  return G_SOURCE_REMOVE;
}

static gboolean on_watchdog(gpointer data) {
  Job *j = data;
  j->watchdog = 0;
  finish(j, "print timed out");
  return G_SOURCE_REMOVE;
}

static void on_load_changed(WebKitWebView *wv, WebKitLoadEvent ev, gpointer data) {
  (void)wv;
  if (ev == WEBKIT_LOAD_FINISHED) start_print(data);
}

static gboolean on_load_failed(WebKitWebView *wv, WebKitLoadEvent ev, char *uri, GError *err, gpointer data) {
  (void)wv; (void)ev; (void)uri; (void)err;
  start_print(data);  // print what there is, as the macOS job does
  return FALSE;
}

static gboolean start_job(gpointer data) {
  Job *j = data;
  if (g_atomic_int_get(&j->abandoned)) { job_unref(j); return G_SOURCE_REMOVE; }
  WebKitSettings *s = webkit_settings_new();
  webkit_settings_set_enable_javascript(s, FALSE);
  webkit_settings_set_javascript_can_open_windows_automatically(s, FALSE);
#if GTK_CHECK_VERSION(4, 0, 0)
  WebKitNetworkSession *ns = webkit_network_session_new_ephemeral();  // nothing persisted
  j->wv = WEBKIT_WEB_VIEW(g_object_new(WEBKIT_TYPE_WEB_VIEW, "network-session", ns, "settings", s, NULL));
  g_object_unref(ns);
  j->host = gtk_window_new();
  gtk_window_set_default_size(GTK_WINDOW(j->host), 800, 600);
  gtk_window_set_child(GTK_WINDOW(j->host), GTK_WIDGET(j->wv));
#else
  WebKitWebContext *ctx = webkit_web_context_new_ephemeral();
  j->wv = WEBKIT_WEB_VIEW(g_object_new(WEBKIT_TYPE_WEB_VIEW, "web-context", ctx, "settings", s, NULL));
  g_object_unref(ctx);
  j->host = gtk_offscreen_window_new();
  gtk_window_set_default_size(GTK_WINDOW(j->host), 800, 600);
  gtk_container_add(GTK_CONTAINER(j->host), GTK_WIDGET(j->wv));
  gtk_widget_show_all(j->host);  // offscreen: nothing appears on screen
#endif
  g_object_unref(s);
  // ponytail: the window is realized but not mapped. If WebKitGTK prints a blank page from an
  // unmapped view, map it (off screen) here instead.
  gtk_widget_realize(j->host);
  g_signal_connect(j->wv, "decide-policy", G_CALLBACK(on_decide_policy), j);
  g_signal_connect(j->wv, "create", G_CALLBACK(on_create), j);
  g_signal_connect(j->wv, "load-changed", G_CALLBACK(on_load_changed), j);
  g_signal_connect(j->wv, "load-failed", G_CALLBACK(on_load_failed), j);
  j->load_timer = g_timeout_add((guint)(j->load_seconds * 1000), on_load_timeout, j);
  j->watchdog = g_timeout_add_seconds((guint)j->limit_seconds, on_watchdog, j);
  webkit_web_view_load_html(j->wv, j->html, NULL);
  return G_SOURCE_REMOVE;
}

char *storeosPrint(const char *html, const char *printer, double loadSeconds, double limitSeconds, unsigned long id) {
  Job *j = g_new0(Job, 1);
  j->refs = 2;  // this caller + the main-thread side
  j->id = id;
  j->html = g_strdup(html);
  j->printer = printer ? g_strdup(printer) : NULL;
  j->load_seconds = loadSeconds;
  j->limit_seconds = limitSeconds;
  g_mutex_init(&j->mu);
  g_cond_init(&j->cond);
  g_main_context_invoke(NULL, start_job, j);

  // The main-thread watchdog answers first; this only covers a main loop that never ran the job.
  gint64 until = g_get_monotonic_time() + (gint64)((limitSeconds + 15) * G_USEC_PER_SEC);
  g_mutex_lock(&j->mu);
  while (!j->done)
    if (!g_cond_wait_until(&j->cond, &j->mu, until)) break;
  if (!j->done) g_atomic_int_set(&j->abandoned, 1);
  char *out = j->done ? (j->result ? strdup(j->result) : NULL) : strdup("print timed out");
  g_mutex_unlock(&j->mu);
  job_unref(j);
  return out;
}

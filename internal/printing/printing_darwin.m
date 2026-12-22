#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// Runs on the main thread; done() is called exactly once.
@interface StoreosJob : NSObject <WKNavigationDelegate, WKUIDelegate>
@property(strong) WKWebView *web;
@property(strong) NSWindow *window;
@property(copy) void (^done)(NSString *err);
@property(copy) void (^loaded)(void);
@property BOOL navigated, finished;
// Set on the print thread the moment the operation ends; wins over a watchdog that fires after it.
@property(atomic, copy) NSString *outcome;  // @"" = printed
@property(weak) NSWindow *host;  // the visible window a print dialog is attached to
@end

@implementation StoreosJob
// Only the initial load; any later navigation (link, redirect, form) is refused.
- (void)webView:(WKWebView *)w
    decidePolicyForNavigationAction:(WKNavigationAction *)a
                    decisionHandler:(void (^)(WKNavigationActionPolicy))handler {
  if (!self.navigated && a.targetFrame.mainFrame) {
    self.navigated = YES;
    handler(WKNavigationActionPolicyAllow);
  } else {
    handler(WKNavigationActionPolicyCancel);
  }
}
- (WKWebView *)webView:(WKWebView *)w
    createWebViewWithConfiguration:(WKWebViewConfiguration *)c
               forNavigationAction:(WKNavigationAction *)a
                    windowFeatures:(WKWindowFeatures *)f {
  return nil;  // no new windows
}
- (void)webView:(WKWebView *)w didFinishNavigation:(WKNavigation *)n { [self markLoaded]; }
- (void)webView:(WKWebView *)w didFailNavigation:(WKNavigation *)n withError:(NSError *)e { [self markLoaded]; }
- (void)webView:(WKWebView *)w didFailProvisionalNavigation:(WKNavigation *)n withError:(NSError *)e { [self markLoaded]; }
- (void)markLoaded {
  if (self.loaded) { void (^cb)(void) = self.loaded; self.loaded = nil; cb(); }
}
- (void)finish:(NSString *)err {
  if (self.finished) return;
  self.finished = YES;
  if (self.outcome) err = self.outcome.length ? self.outcome : nil;
  self.web.navigationDelegate = nil;
  self.web.UIDelegate = nil;
  [self.web stopLoading];
  NSWindow *host = self.host;
  if (host.attachedSheet) [host endSheet:host.attachedSheet];  // a dialog that is still open
  [self.web removeFromSuperview];
  [self.window orderOut:nil];
  [self.window close];
  self.web = nil;
  self.window = nil;
  self.done(err);
}
// AppKit calls this on the thread it printed on; UI teardown belongs on the main one.
- (void)printOperationDidRun:(NSPrintOperation *)op success:(BOOL)ok contextInfo:(void *)ctx {
  // Not successful with the dialog shown: the user pressed Cancel.
  BOOL dialog = op.showsPrintPanel;
  self.outcome = ok ? @"" : (dialog ? @"cancelled" : @"print failed");
  dispatch_async(dispatch_get_main_queue(), ^{
    [self finish:ok ? nil : (dialog ? @"cancelled" : @"print failed")];
  });
}
@end

static const double kPxPerMM = 96.0 / 25.4, kPtPerMM = 72.0 / 25.4;

static void runJob(NSString *html, NSString *printer, NSString *savePath, double wMM, double hMM,
                   double padMM, double loadSeconds, double limitSeconds, void (^done)(NSString *)) {
  StoreosJob *job = [StoreosJob new];
  job.done = done;
  // One watchdog on the main thread ends the job, tears it down and tells the caller, so the
  // caller and the cleanup agree. After finish nothing can report success any more.
  dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(limitSeconds * NSEC_PER_SEC)),
                 dispatch_get_main_queue(), ^{ [job finish:@"print timed out"]; });
  @try {
    NSPrintInfo *info = [[NSPrintInfo sharedPrintInfo] copy];
    if (printer) {
      NSPrinter *p = [NSPrinter printerWithName:printer];
      if (!p) { [job finish:@"unknown printer"]; return; }
      info.printer = p;
    }
    WKWebViewConfiguration *cfg = [WKWebViewConfiguration new];
    cfg.defaultWebpagePreferences.allowsContentJavaScript = NO;
    cfg.preferences.javaScriptCanOpenWindowsAutomatically = NO;
    cfg.websiteDataStore = [WKWebsiteDataStore nonPersistentDataStore];
    NSRect frame = NSMakeRect(0, 0, round(wMM * kPxPerMM), 1);
    job.web = [[WKWebView alloc] initWithFrame:frame configuration:cfg];
    job.web.navigationDelegate = job;
    job.web.UIDelegate = job;
    job.web.underPageBackgroundColor = NSColor.whiteColor;
    // Off-screen, never shown; the web view needs a window to lay out.
    job.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(-20000, -20000, frame.size.width, frame.size.height)
                                             styleMask:NSWindowStyleMaskBorderless
                                               backing:NSBackingStoreBuffered
                                                 defer:NO];
    job.window.releasedWhenClosed = NO;
    [job.window setContentView:job.web];

    __block BOOL started = NO;
    void (^start)(void) = ^{
      if (started) return;
      started = YES;
      void (^go)(double) = ^(double heightPx) {
        @try {
          // Auto height: a portrait roll, as long as the content, however short. Only an explicit
          // page wider than tall is landscape. padMM: see ParsePage's caller (roll labels only).
          // NSPrintInfo swaps a paper that is wider than tall (the PDF came out rotated), so an
          // auto roll is never shorter than it is wide: a short receipt gets a little blank paper.
          double h = hMM > 0 ? hMM + padMM : MAX(wMM + 1.0, ceil(heightPx / kPxPerMM) + 2.0);
          BOOL wide = hMM > 0 && wMM > h;
          // NSPrintInfo wants the paper upright and the orientation separate.
          info.paperSize = wide ? NSMakeSize(h * kPtPerMM, wMM * kPtPerMM) : NSMakeSize(wMM * kPtPerMM, h * kPtPerMM);
          info.orientation = wide ? NSPaperOrientationLandscape : NSPaperOrientationPortrait;
          info.topMargin = info.bottomMargin = info.leftMargin = info.rightMargin = 0;
          info.horizontalPagination = NSPrintingPaginationModeFit;
          info.verticalPagination = NSPrintingPaginationModeAutomatic;
          info.horizontallyCentered = info.verticallyCentered = NO;
          if (savePath) {
            info.jobDisposition = NSPrintSaveJob;
            info.dictionary[NSPrintJobSavingURL] = [NSURL fileURLWithPath:savePath];
          }
          // No background: WebKit's print default leaves CSS backgrounds out (checked in the PDF test).
          [job.web setFrame:NSMakeRect(0, 0, wMM * kPxPerMM, MAX(heightPx, 1))];
          NSPrintOperation *op = [job.web printOperationWithPrintInfo:info];
          // No printer chosen: the system dialog. Named printer: silent.
          op.showsPrintPanel = printer == nil && savePath == nil;
          op.showsProgressPanel = NO;
          op.view.frame = job.web.bounds;
          // runOperation does not work with WKWebView. The dialog is a sheet on a visible window
          // of the app (never the off-screen job window); silent prints use the job window.
          NSWindow *host = job.window;
          if (op.showsPrintPanel) {
            host = nil;
            NSMutableArray<NSWindow *> *candidates = [NSMutableArray array];
            if (NSApp.keyWindow) [candidates addObject:NSApp.keyWindow];
            if (NSApp.mainWindow) [candidates addObject:NSApp.mainWindow];
            [candidates addObjectsFromArray:NSApp.windows];
            for (NSWindow *w in candidates) {
              if (w != job.window && w.isVisible && !w.isMiniaturized) { host = w; break; }
            }
            if (!host) {
              [job finish:@"no window to show the print dialog on"];
              return;
            }
            [NSApp activateIgnoringOtherApps:YES];
            job.host = host;
          }
          [op runOperationModalForWindow:host delegate:job
                          didRunSelector:@selector(printOperationDidRun:success:contextInfo:)
                             contextInfo:NULL];
        } @catch (NSException *e) {
          [job finish:@"print failed"];
        }
      };
      if (hMM > 0) { dispatch_async(dispatch_get_main_queue(), ^{ go(hMM * kPxPerMM); }); return; }
      // JS from the app still runs although the page's own scripts are off.
      [job.web evaluateJavaScript:@"Math.ceil(document.body.getBoundingClientRect().bottom + parseFloat(getComputedStyle(document.body).marginBottom))"
                completionHandler:^(id r, NSError *e) {
                  double px = [r isKindOfClass:NSNumber.class] ? [r doubleValue] : 800;
                  // Not inside WebKit's callback: the print needs the run loop to keep turning.
                  dispatch_async(dispatch_get_main_queue(), ^{ go(px); });
                }];
    };
    job.loaded = start;
    // A slow image must not hold the print for long.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(loadSeconds * NSEC_PER_SEC)),
                   dispatch_get_main_queue(), ^{ [job markLoaded]; });
    [job.web loadHTMLString:html baseURL:nil];
  } @catch (NSException *e) {
    [job finish:@"print failed"];
  }
}

char *storeosPrint(const char *html, const char *printer, const char *savePath, double wMM, double hMM,
                   double padMM, double loadSeconds) {
  NSString *h = [NSString stringWithUTF8String:html];
  NSString *p = printer ? [NSString stringWithUTF8String:printer] : nil;
  NSString *s = savePath ? [NSString stringWithUTF8String:savePath] : nil;
  // A dialog may stay open a long while; a silent print should not take a minute.
  double limit = (!printer && !savePath) ? 600 : 60;
  dispatch_semaphore_t sem = dispatch_semaphore_create(0);
  __block NSString *result = nil;
  dispatch_async(dispatch_get_main_queue(), ^{
    runJob(h, p, s, wMM, hMM, padMM, loadSeconds, limit, ^(NSString *err) {
      result = err;
      dispatch_semaphore_signal(sem);
    });
  });
  // The main-thread watchdog answers first; this only covers a main thread that never ran.
  if (dispatch_semaphore_wait(sem, dispatch_time(DISPATCH_TIME_NOW, (int64_t)((limit + 15) * NSEC_PER_SEC))) != 0)
    return strdup("print timed out");
  return result ? strdup(result.UTF8String) : NULL;
}

// Tests only: a real application loop on the main thread, as in the app (go test has none).
void storeosRunApp(void) {
  [NSApplication sharedApplication];
  [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
  [NSApp run];
}

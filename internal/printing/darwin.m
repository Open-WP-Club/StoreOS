#import <Cocoa/Cocoa.h>
#import <WebKit/WebKit.h>

// Runs on the main thread; done() is called exactly once.
@interface StoreosJob : NSObject <WKNavigationDelegate, WKUIDelegate>
@property(strong) WKWebView *web;
@property(strong) NSWindow *window;
@property(copy) void (^done)(NSString *err);
@property(copy) void (^loaded)(void);
@property BOOL navigated, finished;
@end

@implementation StoreosJob
// Only the initial load; any later navigation (link, redirect, form) is refused.
- (void)webView:(WKWebView *)w
    decidePolicyForNavigationAction:(WKNavigationAction *)a
                    decisionHandler:(void (^)(WKNavigationActionPolicy))handler {
  if (!self.navigated && a.targetFrame.mainFrame) {
    self.navigated = YES;
    handler(WKNavigationActionPolicyAllow);
  } else if (a.targetFrame != nil && !a.targetFrame.mainFrame) {
    handler(WKNavigationActionPolicyAllow);  // subresource frames: none possible, CSP anyway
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
  self.web.navigationDelegate = nil;
  self.web.UIDelegate = nil;
  [self.web stopLoading];
  [self.web removeFromSuperview];
  [self.window orderOut:nil];
  [self.window close];
  self.web = nil;
  self.window = nil;
  self.done(err);
}
// AppKit calls this on the thread it printed on; UI teardown belongs on the main one.
- (void)printOperationDidRun:(NSPrintOperation *)op success:(BOOL)ok contextInfo:(void *)ctx {
  dispatch_async(dispatch_get_main_queue(), ^{ [self finish:ok ? nil : @"print failed"]; });
}
@end

static const double kPxPerMM = 96.0 / 25.4, kPtPerMM = 72.0 / 25.4;

static void runJob(NSString *html, NSString *printer, NSString *savePath, double wMM, double hMM,
                   double loadSeconds, void (^done)(NSString *)) {
  StoreosJob *job = [StoreosJob new];
  job.done = done;
  @try {
    NSPrintInfo *info = [[NSPrintInfo sharedPrintInfo] copy];
    if (printer) {
      NSPrinter *p = [NSPrinter printerWithName:printer];
      if (!p) { done(@"unknown printer"); return; }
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
          double h = hMM > 0 ? hMM : MAX(20.0, ceil(heightPx / kPxPerMM) + 2.0);  // roll: as long as the content
          // NSPrintInfo wants the paper upright and the orientation separate.
          if (hMM > 0) h += 0.5;  // fixed pages: a content-height box that is exactly a page spills a blank one
          BOOL wide = wMM > h;
          info.paperSize = NSMakeSize(MIN(wMM, h) * kPtPerMM, MAX(wMM, h) * kPtPerMM);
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
          // runOperation does not work with WKWebView; a sheet on the key window shows the dialog.
          NSWindow *host = (op.showsPrintPanel ? (NSApp.keyWindow ?: NSApp.mainWindow) : nil) ?: job.window;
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
                   double loadSeconds) {
  NSString *h = [NSString stringWithUTF8String:html];
  NSString *p = printer ? [NSString stringWithUTF8String:printer] : nil;
  NSString *s = savePath ? [NSString stringWithUTF8String:savePath] : nil;
  dispatch_semaphore_t sem = dispatch_semaphore_create(0);
  __block NSString *result = nil;
  dispatch_async(dispatch_get_main_queue(), ^{
    runJob(h, p, s, wMM, hMM, loadSeconds, ^(NSString *err) {
      result = err;
      dispatch_semaphore_signal(sem);
    });
  });
  // The dialog may stay open as long as the user likes; a silent print should not take a minute.
  dispatch_time_t limit = (!printer && !savePath) ? DISPATCH_TIME_FOREVER
                                                   : dispatch_time(DISPATCH_TIME_NOW, 60 * NSEC_PER_SEC);
  if (dispatch_semaphore_wait(sem, limit) != 0) return strdup("print timed out");
  return result ? strdup(result.UTF8String) : NULL;
}

// Tests only: a real application loop on the main thread, as in the app (go test has none).
void storeosRunApp(void) {
  [NSApplication sharedApplication];
  [NSApp setActivationPolicy:NSApplicationActivationPolicyAccessory];
  [NSApp run];
}

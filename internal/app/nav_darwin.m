#import <WebKit/WebKit.h>
#import <objc/runtime.h>
#include "_cgo_export.h"

// Only the app's own pages load in the webview. Everything else, including new-window requests
// (target=_blank, window.open), is cancelled and offered to the system browser.
static void decidePolicy(id self, SEL _cmd, WKWebView *webView, WKNavigationAction *action,
                         void (^decide)(WKNavigationActionPolicy)) {
  NSURL *url = action.request.URL;
  NSString *scheme = url.scheme.lowercaseString;
  if (action.targetFrame != nil &&
      ([scheme isEqualToString:@"wails"] || [scheme isEqualToString:@"about"])) {
    decide(WKNavigationActionPolicyAllow);
    return;
  }
  decide(WKNavigationActionPolicyCancel);
  openExternal((char *)url.absoluteString.UTF8String);
}

// Must run before the window exists: WebKit checks the delegate's methods when it is assigned.
// RE-CHECK THIS GUARD ON EVERY WAILS VERSION BUMP: it patches a private Wails class.
void installNavigationGuard(void) {
  Class delegate = objc_getClass("WebviewWindowDelegate");
  // WebKit prefers the preferences: variant, so ours would be silently ignored if Wails added it.
  SEL preferred = @selector(webView:decidePolicyForNavigationAction:preferences:decisionHandler:);
  if (class_respondsToSelector(delegate, preferred) ||
      !class_addMethod(delegate,
                       @selector(webView:decidePolicyForNavigationAction:decisionHandler:),
                       (IMP)decidePolicy, "v@:@@@?")) {
    // A Wails upgrade renamed the class or added its own policy: fail loudly, never unguarded.
    [NSException raise:@"StoreOS" format:@"could not install the navigation guard"];
  }
}

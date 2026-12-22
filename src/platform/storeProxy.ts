// Under Wails, store requests go through the Go proxy (internal/app/proxy.go): WordPress rejects the
// wails://localhost origin. Only the destination changes: the WooCommerce client (XHR) and
// fetch build and sign each request as before.
const PROXY_PATH = '/__store';
const TARGET_HEADER = 'X-Store-Target';

let installed = false;

/**
 * Sends every cross-origin http(s) XMLHttpRequest to the proxy, with the real URL in a header.
 * The WooCommerce client offers no per-request hook for this. Returns an uninstall function.
 */
export function installStoreProxy(): () => void {
  const open = XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open = function (
    this: XMLHttpRequest,
    method: string,
    url: string | URL,
    ...rest: [boolean?, (string | null)?, (string | null)?]
  ) {
    const target = new URL(url, location.href);
    const direct = !/^https?:$/.test(target.protocol) || target.origin === location.origin;
    open.call(this, method, direct ? url : PROXY_PATH, ...(rest as [boolean]));
    // .href is ASCII, as headers must be.
    if (!direct) this.setRequestHeader(TARGET_HEADER, target.href);
  } as typeof open;
  installed = true;
  return () => {
    XMLHttpRequest.prototype.open = open;
    installed = false;
  };
}

/** fetch() for store URLs. */
export function storeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  if (!installed) return fetch(url, init);
  const headers = new Headers(init.headers);
  headers.set(TARGET_HEADER, new URL(url).href);
  // The proxy does the following, so it has to be told not to.
  if (init.redirect === 'error') headers.set('X-Store-Redirect', 'error');
  return fetch(PROXY_PATH, { ...init, headers });
}

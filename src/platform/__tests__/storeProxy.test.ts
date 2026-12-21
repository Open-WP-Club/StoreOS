import WooCommerceService from '../../services/woocommerce';
import { fetchStoreLogo } from '../../utils/storeLogo';
import { installStoreProxy } from '../storeProxy';

const open = vi.fn();
const setHeader = vi.fn();
let uninstall: (() => void) | undefined;

/** Installs the proxy over spies, so nothing is really opened or sent. */
const underWails = () => {
  vi.spyOn(XMLHttpRequest.prototype, 'open').mockImplementation(open);
  vi.spyOn(XMLHttpRequest.prototype, 'setRequestHeader').mockImplementation(setHeader);
  uninstall = installStoreProxy();
};

/** Makes the real WooCommerce client's XHR answer with the given status and headers. */
const answer = (status: number, headers = '') => {
  vi.spyOn(XMLHttpRequest.prototype, 'send').mockImplementation(function (this: XMLHttpRequest) {
    Object.defineProperties(this, {
      readyState: { value: 4 },
      status: { value: status },
      responseText: { value: '[]' },
      response: { value: '[]' },
    });
    this.getAllResponseHeaders = () => headers;
    setTimeout(() => this.onreadystatechange?.(new Event('readystatechange')));
    setTimeout(() => this.onloadend?.(new ProgressEvent('loadend')));
  });
};

const service = (url: string) =>
  new WooCommerceService({
    id: '1',
    name: 'Shop',
    url,
    consumerKey: 'ck_test',
    consumerSecret: 'cs_test',
  } as never);

const sentTarget = () =>
  new URL(setHeader.mock.calls.find(([name]) => name === 'X-Store-Target')![1] as string);

describe('store requests under Wails', () => {
  afterEach(() => {
    uninstall?.();
    uninstall = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('go to the proxy with the store URL and keys in a header', async () => {
    underWails();
    answer(200);

    await service('https://магазин.бг').getOrders({ search: 'Иван' } as never);

    expect(open.mock.calls[0]).toEqual(['GET', '/__store', true]);
    const target = sentTarget();
    expect(target.origin).toBe('https://xn--80aairftm.xn--90ae');
    expect(target.pathname).toBe('/wp-json/wc/v3/orders');
    expect(target.searchParams.get('consumer_secret')).toBe('cs_test');
    expect(target.searchParams.get('search')).toBe('Иван');
  });

  it('keep the OAuth signature of an http store on the real URL', async () => {
    underWails();
    answer(200);

    await service('http://localhost:8080').getOrders();

    const target = sentTarget();
    expect(target.host).toBe('localhost:8080');
    expect(target.searchParams.get('oauth_consumer_key')).toBe('ck_test');
    expect(target.searchParams.get('oauth_signature')).toBeTruthy();
  });

  it.each([
    [401, '', 'invalid_credentials'],
    [502, 'x-store-proxy-error: network', 'offline'],
    [502, 'x-store-proxy-error: timeout', 'timeout'],
    [502, '', undefined], // the store's own 502
  ])('map status %s "%s" to %s', async (status, headers, code) => {
    underWails();
    answer(status, headers);

    const result = await service('https://shop.test').testConnection();

    expect(result).toMatchObject({ success: false });
    expect((result as { code?: string }).code).toBe(code);
  });

  it('leave same-origin and non-http requests alone', () => {
    underWails();

    new XMLHttpRequest().open('POST', '/wails/runtime', true);
    new XMLHttpRequest().open('GET', 'blob:abc');

    expect(open.mock.calls).toEqual([
      ['POST', '/wails/runtime', true],
      ['GET', 'blob:abc'],
    ]);
    expect(setHeader).not.toHaveBeenCalled();
  });

  it('include the logo lookup', async () => {
    underWails();
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);

    await fetchStoreLogo('https://shop.test');

    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/__store');
    expect((init.headers as Headers).get('X-Store-Target')).toBe('https://shop.test/wp-json/');
    expect((init.headers as Headers).get('X-Store-Redirect')).toBe('error');
  });

  it('report a refused redirect as an error, not as offline', async () => {
    underWails();
    answer(301);

    const result = await service('https://shop.test').testConnection();

    expect(result).toMatchObject({ success: false });
    expect((result as { code?: string }).code).toBeUndefined();
  });

  it('are untouched outside Wails', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);

    await fetchStoreLogo('https://shop.test');

    expect(fetchMock.mock.calls[0]![0]).toBe('https://shop.test/wp-json/');
  });
});

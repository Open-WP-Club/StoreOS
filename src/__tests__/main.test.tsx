import { bg, en } from '../utils/locales';

const app = vi.hoisted(() => ({ imported: vi.fn() }));

vi.mock('../platform/wails', () => ({ installWailsBridge: () => {} }));
vi.mock('../App', () => {
  app.imported();
  return { default: () => <p>the app</p> };
});

const boot = async (decrypt: (b64: string) => Promise<string>) => {
  document.body.innerHTML = '<div id="root"></div>';
  window.electronAPI = {
    secureStorageAsync: { decrypt, encrypt: async (text: string) => text },
  } as unknown as Window['electronAPI'];
  vi.resetModules();
  await import('../main');
};

describe('boot', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('woocommerce-app-settings', 'enc:v1:pin');
    localStorage.setItem('woocommerce-stores', 'enc:v1:stores');
    app.imported.mockClear();
  });
  afterEach(() => {
    delete window.electronAPI;
  });

  it('does not import or render App when a value cannot be decrypted', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const decrypt = vi.fn(() => Promise.reject(new Error('denied')));
    await boot(decrypt);
    await vi.waitFor(() => expect(document.body.textContent).toContain(bg['common.tryAgain']));
    expect(document.body.textContent).toContain(en['common.secureStorageLocked']);
    expect(app.imported).not.toHaveBeenCalled();
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('woocommerce-app-settings')).toBe('enc:v1:pin');
    expect(localStorage.getItem('woocommerce-stores')).toBe('enc:v1:stores');
  });

  it('renders App when everything decrypts', async () => {
    await boot(async () => '{}');
    await vi.waitFor(() => expect(document.body.textContent).toBe('the app'));
  });
});

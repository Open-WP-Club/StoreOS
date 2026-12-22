import { createSecureStorage, initSecureStorage, secureStorageFailed } from '../secureStorage';

const fakeApi = {
  encrypt: (t: string) => btoa(`k:${t}`),
  decrypt: (b: string) => atob(b).slice(2),
};
const nullApi = { encrypt: () => null, decrypt: () => null };
const setApi = (secureStorage: unknown): void => {
  window.electronAPI = { secureStorage } as unknown as Window['electronAPI'];
};

describe('createSecureStorage', () => {
  beforeEach(async () => {
    localStorage.clear();
    window.electronAPI = undefined;
    await initSecureStorage(); // forgets what earlier tests read
  });
  afterEach(() => {
    window.electronAPI = undefined;
  });

  it('falls back to plaintext without a bridge', () => {
    const s = createSecureStorage();
    s.setItem('k', '{"a":1}');
    expect(localStorage.getItem('k')).toBe('{"a":1}');
    expect(s.getItem('k')).toBe('{"a":1}');
  });

  it('encrypts at rest and round-trips with the sync bridge', () => {
    setApi(fakeApi);
    const s = createSecureStorage();
    s.setItem('k', '{"consumerSecret":"cs_test"}');
    const raw = localStorage.getItem('k') as string;
    expect(raw.startsWith('enc:v1:')).toBe(true);
    expect(raw).not.toContain('cs_test');
    expect(s.getItem('k')).toBe('{"consumerSecret":"cs_test"}');
  });

  it('migrates legacy plaintext transparently', () => {
    localStorage.setItem('k', '{"consumerSecret":"cs_test"}');
    setApi(fakeApi);
    expect(createSecureStorage().getItem('k')).toBe('{"consumerSecret":"cs_test"}');
    expect(localStorage.getItem('k')).toMatch(/^enc:v1:/);
  });

  it('returns null when the keychain cannot decrypt', () => {
    localStorage.setItem('k', 'enc:v1:abc');
    setApi(nullApi);
    const s = createSecureStorage();
    expect(s.getItem('k')).toBeNull();
    s.setItem('k', 'default state');
    s.removeItem('k');
    expect(localStorage.getItem('k')).toBe('enc:v1:abc');
    expect(secureStorageFailed()).toBe(true);
  });

  it('does not overwrite an encrypted value when there is no bridge', () => {
    localStorage.setItem('k', 'enc:v1:abc');
    const s = createSecureStorage();
    expect(s.getItem('k')).toBeNull();
    s.setItem('k', 'default state');
    expect(localStorage.getItem('k')).toBe('enc:v1:abc');
  });

  it('keeps plaintext when encryption is unavailable', () => {
    setApi(nullApi);
    createSecureStorage().setItem('k', 'v');
    expect(localStorage.getItem('k')).toBe('v');
  });
});

describe('createSecureStorage with async encryption (Wails)', () => {
  type Done = (value: string) => void;
  const pending: Done[] = [];
  const api = {
    encrypt: vi.fn((_text: string) => new Promise<string>((resolve) => pending.push(resolve))),
    decrypt: vi.fn(async (b64: string) => atob(b64)),
  };
  const settle = () => new Promise((r) => setTimeout(r));
  const boot = async () => {
    window.electronAPI = { secureStorageAsync: api } as unknown as Window['electronAPI'];
    await initSecureStorage();
    return createSecureStorage();
  };

  beforeEach(() => {
    localStorage.clear();
    pending.length = 0;
  });
  afterEach(() => {
    window.electronAPI = undefined;
  });

  it('decrypts at boot so getItem is synchronous', async () => {
    localStorage.setItem('k', `enc:v1:${btoa('secret')}`);
    expect((await boot()).getItem('k')).toBe('secret');
  });

  it('returns a new value at once and stores writes in call order', async () => {
    const s = await boot();
    s.setItem('k', 'first');
    await settle();
    s.setItem('k', 'second');
    expect(s.getItem('k')).toBe('second');
    await settle();
    // The second encryption does not start until the first is stored.
    expect(pending).toHaveLength(1);
    pending[0]!('FIRST');
    await settle();
    pending[1]!('SECOND');
    await settle();
    expect(localStorage.getItem('k')).toBe('enc:v1:SECOND');
  });

  it('coalesces writes that are waiting into one with the latest value', async () => {
    const s = await boot();
    api.encrypt.mockClear();
    s.setItem('k', '1');
    await settle();
    for (const value of ['2', '3', '4']) s.setItem('k', value);
    pending[0]!('A');
    await settle();
    expect(api.encrypt.mock.calls).toEqual([['1'], ['4']]);
  });

  it('keeps a value set right after a removal', async () => {
    const s = await boot();
    s.setItem('k', 'old');
    s.removeItem('k');
    s.setItem('k', 'new');
    await settle();
    pending.forEach((done) => done('NEW'));
    await settle();
    pending.at(-1)!('NEW');
    await settle();
    expect(localStorage.getItem('k')).toBe('enc:v1:NEW');
  });

  it('migrates legacy plaintext', async () => {
    localStorage.setItem('k', 'legacy');
    expect((await boot()).getItem('k')).toBe('legacy');
    await settle();
    pending[0]!('SEALED');
    await settle();
    expect(localStorage.getItem('k')).toBe('enc:v1:SEALED');
  });

  it('keeps a value it cannot decrypt and reports it', async () => {
    localStorage.setItem('k', 'enc:v1:abc');
    api.decrypt.mockRejectedValueOnce(new Error('denied'));
    const s = await boot();
    expect(secureStorageFailed()).toBe(true);
    expect(s.getItem('k')).toBeNull();
    s.setItem('k', 'default state');
    s.removeItem('k');
    await settle();
    expect(localStorage.getItem('k')).toBe('enc:v1:abc');
    expect(pending).toHaveLength(0);
  });

  it('never falls back to plaintext when encryption fails', async () => {
    api.encrypt.mockRejectedValueOnce(new Error('locked'));
    const s = await boot();
    s.setItem('k', 'secret');
    await settle();
    expect(localStorage.getItem('k')).toBeNull();
    expect(secureStorageFailed()).toBe(true);
  });
});

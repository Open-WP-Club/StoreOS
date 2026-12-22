import { expect } from '@playwright/test';
import { test, launchApp, newProfile, seedStore, ARTIFACTS } from './app';
import { startMockWoo, CK, CS } from './mockWoo';

// 1. Secure storage: credentials encrypted at rest through the bridge, survive restart, legacy
// plaintext migrated. (The real keychain is covered by the Go tests in internal/secure.)
test('secure storage encrypts credentials, survives restart, migrates plaintext', async () => {
  const mock = await startMockWoo();
  const profile = newProfile();
  let app = await launchApp(profile);

  expect(
    await app.page.evaluate(() => typeof window.electronAPI?.secureStorageAsync?.encrypt)
  ).toBe('function');
  await seedStore(app.page, mock.url, CK, CS); // legacy plaintext shape + reload
  await expect.poll(() => mock.log.length, { timeout: 30_000 }).toBeGreaterThan(0);

  await expect
    .poll(() => app.page.evaluate(() => localStorage.getItem('woocommerce-stores')))
    .toMatch(/^enc:v1:/); // plaintext legacy value was re-written encrypted
  const raw = (await app.page.evaluate(() => localStorage.getItem('woocommerce-stores')))!;
  expect(raw).not.toContain(CK);
  expect(raw).not.toContain(CS);
  expect(app.bridge.encryptCalls).toBeGreaterThan(0);
  expect(mock.denied()).toBe(0);
  await app.page.screenshot({ path: `${ARTIFACTS}/1-safestorage-first-run.png` });
  await app.close();

  // Restart on the same profile: must decrypt and still authenticate.
  mock.log.length = 0;
  app = await launchApp(profile);
  // Orders/products come from the persisted cache now; coupons were never loaded, so this calls the API.
  await app.page.evaluate(() => {
    location.hash = '#/coupons';
  });
  await expect.poll(() => mock.log.length, { timeout: 30_000 }).toBeGreaterThan(0);
  const raw2 = await app.page.evaluate(() => localStorage.getItem('woocommerce-stores'));
  expect(raw2).toMatch(/^enc:v1:/);
  expect(raw2).not.toContain(CK);
  expect(mock.denied()).toBe(0);
  await app.page.screenshot({ path: `${ARTIFACTS}/1-safestorage-after-restart.png` });
  await app.close();
  await mock.close();
});

// 2. The keychain refusing to decrypt must keep the app closed (locked screen), not start empty.
test('undecryptable stored values show the locked screen and are left untouched', async () => {
  const mock = await startMockWoo();
  const profile = newProfile();
  let app = await launchApp(profile);
  await seedStore(app.page, mock.url, CK, CS);
  await expect
    .poll(() => app.page.evaluate(() => localStorage.getItem('woocommerce-stores')))
    .toMatch(/^enc:v1:/);
  const stored = await app.page.evaluate(() => localStorage.getItem('woocommerce-stores'));
  await app.close();

  app = await launchApp(profile);
  app.bridge.decryptWorks = false;
  await app.page.reload();
  await expect(app.page.getByRole('alert')).toBeVisible({ timeout: 15_000 });
  expect(await app.page.evaluate(() => localStorage.getItem('woocommerce-stores'))).toBe(stored);
  await app.close();
  await mock.close();
});

// 6. PIN lock throttling persists across restart.
test('PIN lockout persists across restart', async () => {
  const profile = newProfile();
  let app = await launchApp(profile);
  // Legacy bare hash of "1234" (the app migrates it on first successful unlock).
  await app.page.evaluate(() => {
    let h = 0;
    for (const c of '1234') {
      h = (h << 5) - h + c.charCodeAt(0);
      h &= h;
    }
    localStorage.setItem(
      'woocommerce-app-settings',
      JSON.stringify({
        state: {
          language: 'bg', // the assertions below are Bulgarian
          pinEnabled: true,
          pinCode: h.toString(36),
          pinTimeout: 30,
          lastActivity: 1,
          failedPinAttempts: 0,
          pinLockedUntil: null,
        },
        version: 0,
      })
    );
  });
  await app.page.reload();
  await expect(app.page.getByText('Заключено')).toBeVisible({ timeout: 15_000 });
  await app.page.screenshot({ path: `${ARTIFACTS}/6-pin-locked.png` });

  for (let i = 0; i < 5; i++) {
    await enter(app.page, '9999');
    await app.page.waitForTimeout(600);
  }
  await expect(app.page.getByText(/Твърде много опити/)).toBeVisible({ timeout: 5000 });
  const st = async () => {
    // Settings are stored encrypted (enc:v1:); read them the way the fake keychain decrypts.
    const raw = await app.page.evaluate(() => localStorage.getItem('woocommerce-app-settings')!);
    const json = raw.startsWith('enc:v1:') ? app.bridge.decrypt(raw.slice('enc:v1:'.length)) : raw;
    return JSON.parse(json).state;
  };
  const s1 = await st();
  console.log(
    'after 5 failures:',
    s1.failedPinAttempts,
    'lockedUntil in',
    Math.round((s1.pinLockedUntil - Date.now()) / 1000),
    's'
  );
  expect(s1.failedPinAttempts).toBe(5);
  expect(s1.pinLockedUntil).toBeGreaterThan(Date.now());
  await app.page.screenshot({ path: `${ARTIFACTS}/6-pin-throttled.png` });
  await app.close();

  // Restart: the correct PIN must still be refused while locked out.
  app = await launchApp(profile);
  await expect(app.page.getByText('Заключено')).toBeVisible({ timeout: 15_000 });
  const s2 = await st();
  expect(s2.pinLockedUntil).toBe(s1.pinLockedUntil);
  await enter(app.page, '1234');
  await expect(app.page.getByText(/Твърде много опити|Грешен PIN/)).toBeVisible({ timeout: 5000 });
  await expect(app.page.getByText('Заключено')).toBeVisible(); // still locked despite correct PIN
  await app.page.screenshot({ path: `${ARTIFACTS}/6-pin-after-restart.png` });
  await app.close();
});

async function enter(page: import('@playwright/test').Page, pin: string) {
  for (const d of pin) await page.getByRole('button', { name: d, exact: true }).click();
}

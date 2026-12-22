import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test, launchApp, newProfile, seedStore } from './app';
import { CK, CS, startMockWoo } from './mockWoo';

const goto = (page: Page, route: string) =>
  page.evaluate((r) => {
    location.hash = `#/${r}`;
  }, route);

const storedPresets = (page: Page) =>
  page.evaluate(() => {
    const raw = localStorage.getItem('woocommerce-search');
    return (JSON.parse(raw ?? '{}').state?.savedFilterPresets ?? []) as { name: string }[];
  });

/** Orders page: search for Buyer5 and save it as a view called `name` through the Presets UI. */
async function saveOrdersView(page: Page, name: string) {
  await goto(page, 'orders');
  const search = page.getByPlaceholder(/Search by order ID/);
  await search.fill('Buyer5');
  await page.getByRole('button', { name: /Presets/ }).click();
  await page.getByRole('button', { name: 'Save Current Filters' }).click();
  await page.getByLabel('Preset Name').fill(name);
  await page.getByRole('button', { name: 'Save Preset' }).click();
  await expect.poll(() => storedPresets(page).then((p) => p.map((x) => x.name))).toContain(name);
}

test('saved view: save from Orders, survives an app restart, re-applies the search', async () => {
  const mock = await startMockWoo({ orders: 30, products: 5, customers: 5 });
  const profile = newProfile();
  let app = await launchApp(profile);
  await seedStore(app.page, mock.url, CK, CS);
  await expect(async () => {
    expect(mock.log.some((l) => l.endsWith('/orders'))).toBe(true);
  }).toPass({ timeout: 30_000 });
  await saveOrdersView(app.page, 'My buyer view');
  await app.close();

  app = await launchApp(profile);
  await goto(app.page, 'orders');
  const search = app.page.getByPlaceholder(/Search by order ID/);
  await expect(search).toHaveValue('');
  await app.page.getByRole('button', { name: /Presets/ }).click();
  await app.page.getByRole('button', { name: /^My buyer view/ }).click();
  await expect(search).toHaveValue('Buyer5');
  await app.close();
  await mock.close();
});

test('backup: Create Backup -> wipe the view -> Restore from Backup brings it back (encrypted creds)', async () => {
  const mock = await startMockWoo({ orders: 30, products: 5, customers: 5 });
  const app = await launchApp(newProfile());
  const { page } = app;
  await seedStore(page, mock.url, CK, CS);
  await saveOrdersView(page, 'Backed-up view');

  await goto(page, 'settings');
  // Under Wails the blob goes to the native "Save as" (bridge.saveFile); the fake records it.
  await page.locator('#settings-backup-passphrase').fill('e2e-passphrase');
  await page.getByRole('button', { name: /^(Create Backup|Създай Backup)$/ }).click();
  await expect.poll(() => app.bridge.files.downloads.length).toBe(1);
  const json = app.bridge.files.downloads[0]!.data.toString('utf8');
  expect(json).not.toContain(CK);
  expect(json).not.toContain(CS);
  expect(JSON.parse(json).data.encryptedCredentials).toBeTruthy();
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'storeos-bk-')), 'backup.json');
  fs.writeFileSync(file, json);

  // Wipe the saved view, then restore from the file through the hidden file input.
  await page.evaluate(() => {
    localStorage.removeItem('woocommerce-search');
  });
  await page.reload();
  await goto(page, 'settings');
  expect(await storedPresets(page)).toEqual([]);
  await page.locator('input[type=file]').setInputFiles(file);
  await page.locator('#settings-restore-passphrase').fill('e2e-passphrase');
  await page.getByRole('button', { name: /^(Confirm|Потвърди)$/ }).click();
  await expect
    .poll(() => storedPresets(page).then((p) => p.map((x) => x.name)), { timeout: 15_000 })
    .toContain('Backed-up view');
  expect(mock.denied()).toBe(0);
  await app.close();
  await mock.close();
});

test('scheduled reports: settings persist across restart; enabling is blocked without a folder', async () => {
  // File generation is covered by the next test (the folder dialog can't be driven over CDP).
  const mock = await startMockWoo({ orders: 5, products: 5, customers: 5 });
  const profile = newProfile();
  let app = await launchApp(profile);
  // Settings sections (other than Stores) only render once a store exists.
  await seedStore(app.page, mock.url, CK, CS);
  await goto(app.page, 'settings');
  const enable = app.page.getByLabel(/Enable scheduled reports|Включи планирани отчети/);
  await expect(enable).toBeDisabled();
  await expect(app.page.getByText(/No folder selected|Не е избрана папка/).first()).toBeVisible();

  await app.page.locator('#sr-type').selectOption('sales-summary');
  await app.page.locator('#sr-format').selectOption('pdf');
  await app.page.locator('#sr-freq').selectOption('weekly');
  await app.page.locator('#sr-day').selectOption('3');
  await app.page.locator('#sr-time').fill('07:45');
  await expect
    .poll(() =>
      app.page.evaluate(() => JSON.parse(localStorage.getItem('scheduled-reports') ?? '{}').state)
    )
    .toMatchObject({
      reportType: 'sales-summary',
      format: 'pdf',
      frequency: 'weekly',
      weekday: 3,
      time: '07:45',
      enabled: false,
    });
  await app.close();

  app = await launchApp(profile);
  await goto(app.page, 'settings');
  await expect(app.page.locator('#sr-type')).toHaveValue('sales-summary');
  await expect(app.page.locator('#sr-freq')).toHaveValue('weekly');
  await expect(app.page.locator('#sr-day')).toHaveValue('3');
  await expect(app.page.locator('#sr-time')).toHaveValue('07:45');
  await app.close();
  await mock.close();
});

test('scheduled reports: a due report is written to the chosen folder', async () => {
  const mock = await startMockWoo({ orders: 5, products: 5, customers: 5 });
  const profile = newProfile();
  const outDir = '/fake/reports'; // the folder the fake "native dialog" hands out
  const app = await launchApp(profile);
  app.bridge.dirs.reports = outDir;
  await seedStore(app.page, mock.url, CK, CS);
  // Daily slot at 00:00 is always in the past today; a lastRun before it makes the report due.
  await app.page.evaluate((dir) => {
    const lastRun = new Date().setHours(0, 0, 0, 0) - 3_600_000;
    localStorage.setItem(
      'scheduled-reports',
      JSON.stringify({
        state: {
          enabled: true,
          outputDir: dir,
          reportType: 'sales-summary',
          format: 'csv',
          frequency: 'daily',
          weekday: 1,
          time: '00:00',
          notify: false,
          lastRun,
        },
        version: 0,
      })
    );
  }, outDir);
  await app.page.reload();
  await expect
    .poll(
      () => app.bridge.files.reports.filter((f) => /^sales-summary-.*\.csv$/.test(f.name)).length,
      { timeout: 30_000 }
    )
    .toBe(1);
  await app.close();
  await mock.close();
});

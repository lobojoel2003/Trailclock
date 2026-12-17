import { expect, type Page } from '@playwright/test';

export const TOKEN = 'e2e-race-token';

/** Open the app and wait for the local database to be ready. */
export async function open(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 20_000 });
}

export async function loadDemo(page: Page) {
  await open(page, '/');
  await page.getByTestId('load-demo').click();
  await expect(page.getByRole('heading', { name: 'Boreal Ridge 300 (demo)' })).toBeVisible();
}

export async function chooseCheckpoint(page: Page, id: string) {
  await page.goto('/log');
  const current = page.getByTestId('log-checkpoint');
  if (await current.isVisible().catch(() => false)) {
    await page.getByRole('button', { name: 'Change checkpoint' }).click();
  }
  await page.getByTestId(`choose-${id}`).click();
  await expect(page.getByTestId('log-checkpoint')).toBeVisible();
}

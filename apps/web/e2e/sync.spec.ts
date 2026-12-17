import { expect, test } from '@playwright/test';
import { TOKEN, chooseCheckpoint, loadDemo, open } from './fixtures';

test('two tablets share one race through the hub', async ({ browser, baseURL }) => {
  const hq = await (await browser.newContext()).newPage();
  const tablet = await (await browser.newContext()).newPage();

  await loadDemo(hq);
  await hq.goto('/sync');
  await hq.getByTestId('hub-url').fill(baseURL!);
  await hq.getByTestId('hub-token').fill(TOKEN);
  await hq.getByRole('button', { name: 'Save hub' }).click();
  await expect(hq.getByTestId('sync-pending')).toHaveText('0 entries', { timeout: 20_000 });
  await hq.goto('/setup');
  const raceId = (await hq.getByTestId('race-id').textContent())!.trim();
  await hq.goto('/sync');

  await open(tablet, '/sync');
  await tablet.getByTestId('hub-url').fill(baseURL!);
  await tablet.getByTestId('hub-token').fill(TOKEN);
  await tablet.getByRole('button', { name: 'Races on this hub' }).click();
  await tablet.getByRole('listitem').filter({ hasText: raceId }).getByRole('button', { name: 'Join' }).click();
  await expect(tablet.getByText('Race downloaded from the hub')).toBeVisible({ timeout: 20_000 });

  await chooseCheckpoint(tablet, 'finish');
  const bib = tablet.getByTestId('team-grid').locator('[data-testid^="bib-"]').first();
  const id = (await bib.getAttribute('data-testid'))!.replace('bib-', '');
  await bib.click();
  await tablet.getByTestId('save-entry').click();
  await expect(tablet.getByText(`#${id} signed in`)).toBeVisible();
  await tablet.goto('/sync');
  await tablet.getByTestId('sync-now').click();
  // Nothing left to send means the hub has the sign-in.
  await expect(tablet.getByTestId('sync-pending')).toHaveText('0 entries', { timeout: 20_000 });

  await hq.getByTestId('sync-now').click();
  await expect(hq.getByTestId('sync-last')).toContainText(/received [1-9]/, { timeout: 20_000 });
  await hq.goto(`/team/${id}`);
  await expect(hq.getByText('Finished', { exact: true }).first()).toBeVisible();
});

test('a wrong race token is reported, not hidden', async ({ page, baseURL }) => {
  await loadDemo(page);
  await page.goto('/sync');
  await page.getByTestId('hub-url').fill(baseURL!);
  await page.getByTestId('hub-token').fill('wrong');
  await page.getByRole('button', { name: 'Save hub' }).click();
  await expect(page.getByTestId('sync-status')).toContainText('Unauthorized');
});

test('the app opens offline once installed', async ({ page, context }) => {
  await loadDemo(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await context.setOffline(true);
  await page.goto('/standings');
  await expect(page.getByTestId('standings-table')).toBeVisible();
  await context.setOffline(false);
});

import { expect, test } from '@playwright/test';
import { chooseCheckpoint, loadDemo } from './fixtures';

test('a checker signs a team in at the finish in a few taps', async ({ page }) => {
  await loadDemo(page);
  await chooseCheckpoint(page, 'finish');
  const bib = page.getByTestId('team-grid').locator('[data-testid^="bib-"]').first();
  const id = (await bib.getAttribute('data-testid'))!.replace('bib-', '');
  await bib.click();
  const sheet = page.getByTestId('entry-sheet');
  await expect(sheet).toBeVisible();
  await expect(sheet.getByText('Sign in · Aurora Landing (finish)')).toBeVisible();
  await sheet.getByRole('button', { name: 'One fewer' }).click();
  await page.getByTestId('save-entry').click();
  await expect(page.getByText(`#${id} signed in`)).toBeVisible();

  // The entry survives a reload: it is stored in SQLite on this device.
  await page.reload();
  await expect(page.getByTestId('log-checkpoint')).toHaveText('Aurora Landing (finish)');
  await expect(page.locator('table.data tbody tr').first()).toContainText(id);
  await page.goto(`/team/${id}`);
  await expect(page.getByText('Finished', { exact: true }).first()).toBeVisible();
});

test('leaving before a mandatory rest ends raises a violation', async ({ page }) => {
  await loadDemo(page);
  await chooseCheckpoint(page, 'lynx-creek');
  await page.getByTestId('tab-here').click();
  const resting = page.locator('[data-testid^="bib-"]:has(.wait)').first();
  const id = (await resting.getAttribute('data-testid'))!.replace('bib-', '');
  await resting.click();
  await expect(page.getByRole('alert').filter({ hasText: 'before the mandatory rest ends' })).toBeVisible();
  await page.getByTestId('vet-toggle').click();
  await page.getByTestId('save-entry').click();
  await expect(page.getByText(`#${id} signed out`)).toBeVisible();
  await page.goto('/warnings');
  await expect(
    page
      .getByTestId('warnings')
      .locator('[data-code="REST_MISSED"]')
      .filter({ hasText: `#${id} ` }),
  ).toBeVisible();
});

test('bib keypad opens the right team, and entries can be undone', async ({ page }) => {
  await loadDemo(page);
  await chooseCheckpoint(page, 'finish');
  await page.getByRole('button', { name: 'Enter bib' }).click();
  await page.getByRole('button', { name: '1', exact: true }).click();
  await page.getByRole('button', { name: '0', exact: true }).click();
  await page.getByRole('button', { name: 'Go', exact: true }).click();
  const sheet = page.getByTestId('entry-sheet');
  await expect(sheet.getByText('Ines Barrow')).toBeVisible();
  await page.getByTestId('save-entry').click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText('Entry for #10 undone')).toBeVisible();
  await page.goto('/team/10');
  await expect(page.locator('tr.voided')).toHaveCount(1);
});

import { expect, test } from '@playwright/test';
import { loadDemo, open } from './fixtures';

test('first visit offers demo, new race and hub', async ({ page }) => {
  await open(page);
  await expect(page.getByRole('heading', { name: /Checkpoint logs and standings/ })).toBeVisible();
  await expect(page.getByTestId('load-demo')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Connect to a hub' })).toBeVisible();
});

test('demo race shows a live overview', async ({ page }) => {
  await loadDemo(page);
  await expect(page.getByText('Leaders')).toBeVisible();
  await expect(page.locator('.kpi').filter({ hasText: 'Finished' }).locator('.value')).not.toHaveText('0');
  await expect(page.locator('.kpi').filter({ hasText: 'Rule alerts' }).locator('.value')).not.toHaveText('0');
});

test('standings rank teams and switch to rest-adjusted order', async ({ page }) => {
  await loadDemo(page);
  await page.getByRole('link', { name: 'Standings' }).first().click();
  const rows = page.getByTestId('standings-table').locator('tbody tr');
  await expect(rows).toHaveCount(14);
  await expect(rows.first().locator('td').first()).toHaveText('1');
  await page.getByTestId('sort-adjusted').click();
  await expect(page.getByText(/Rest-adjusted: teams at the same checkpoint/)).toBeVisible();
  await rows.first().click();
  await expect(page.getByTestId('splits')).toBeVisible();
});

test('alerts list rule violations and data warnings', async ({ page }) => {
  await loadDemo(page);
  await page.goto('/warnings');
  const list = page.getByTestId('warnings');
  await expect(list.locator('[data-code="REST_SHORT"]')).toHaveCount(1);
  await expect(list.locator('[data-code="DUPLICATE_RECORD"]')).toHaveCount(1);
  await expect(list.locator('[data-code="VET_NOT_SIGNED"]')).toHaveCount(1);
});

test('rookie report cards are ready to print', async ({ page }) => {
  await loadDemo(page);
  await page.goto('/export');
  await page.getByRole('link', { name: /Print all/ }).click();
  await expect(page.getByRole('heading', { name: 'Rookie report card' })).toHaveCount(4);
});

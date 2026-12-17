import { expect, test } from '@playwright/test';
import { open } from './fixtures';

test('officials create a race, add teams and start logging', async ({ page }) => {
  await open(page);
  await page.getByLabel('Race name').fill('Copper Ridge 200');
  await page.getByText('Blank race').click();
  await page.getByRole('button', { name: 'Create race' }).click();
  await expect(page.getByRole('heading', { name: 'Race setup' })).toBeVisible();

  await page.getByRole('button', { name: 'Course' }).click();
  await page.getByRole('button', { name: 'Add checkpoint' }).click();
  await page.getByLabel('Checkpoint name').nth(1).fill('Bear Lake');
  await page.getByLabel('Checkpoint name').nth(1).blur();

  await page.getByRole('button', { name: /^Teams/ }).click();
  await page.getByRole('button', { name: 'Paste from spreadsheet' }).click();
  await page.getByRole('textbox', { name: /One team per line/ }).fill('7, Ruth Example, yes\n8, Sam Sample, no');
  await page.getByRole('button', { name: 'Add to roster' }).click();
  await page.getByTestId('save-setup').click();
  await expect(page.getByText('Race setup saved')).toBeVisible();

  await page.goto('/log');
  await page.getByTestId('choose-bear-lake').click();
  await expect(page.getByTestId('bib-7')).toBeVisible();
  await expect(page.getByTestId('bib-8')).toBeVisible();
});

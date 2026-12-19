import { expect } from '@playwright/test';
import { test } from '../helpers/session';
import {
  countSaves, createTicket, enterEdit, expectShown, expectViewMode, head, markNoReload, moveTo, pick, quick, save,
  stepButton, uniqueSubject,
} from '../helpers/editor';

// Seed (test/e2e_seed.rb): quick steps New -> Assigned, New -> Resolved, Assigned -> Resolved, Feedback -> Closed;
// the editor role may not move Feedback -> Closed; Resolved needs an estimated time.

const history = (page) => page.locator('#history .journal');

test('Q1. a step button saves the status in one click, once', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Step') });
  const saves = countSaves(page, id);
  const noReload = await markNoReload(page);
  const before = await history(page).count();

  await expect(quick(page).locator('.ie-step')).toHaveText(['→ Assigned', '→ Resolved']);
  await stepButton(page, 'Assigned').dblclick();

  await expectShown(page, 'status', 'Assigned');
  await expect(history(page)).toHaveCount(before + 1);
  await expect(history(page).last()).toContainText('Status changed from New to Assigned');
  expect(saves.count()).toBe(1);
  await expect(quick(page).locator('.ie-step')).toHaveText(['→ Resolved']);
  await expectViewMode(page);
  await noReload();
});

test('Q2. no button for a move the workflow forbids', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Forbidden') });
  await pick(page, 'status', 'Feedback');
  await save(page);
  await expectViewMode(page);
  await expectShown(page, 'status', 'Feedback');

  await expect(stepButton(page, 'Closed')).toHaveCount(0);
  await expect(quick(page).locator('.ie-move option', { hasText: 'Closed' })).toHaveCount(0);
});

test('Q3. Move to... lists the other allowed statuses and saves', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Menu') });
  const saves = countSaves(page, id);
  const noReload = await markNoReload(page);

  await expect(quick(page).locator('.ie-move option')).toHaveText(['Move to…', 'Feedback', 'Closed']);
  await moveTo(page, 'Feedback');

  await expectShown(page, 'status', 'Feedback');
  await expect(history(page).last()).toContainText('Status changed from New to Feedback');
  expect(saves.count()).toBe(1);
  await noReload();
});

test('Q5. buttons hide while the panel is open', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Hide') });
  await expect(quick(page)).toBeVisible();

  await enterEdit(page);
  await expect(quick(page)).toBeHidden();
  await head(page).getByRole('button', { name: 'Cancel' }).click();
  await expectViewMode(page);
  await expect(quick(page)).toBeVisible();
});

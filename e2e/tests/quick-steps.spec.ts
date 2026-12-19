import { expect } from '@playwright/test';
import { test } from '../helpers/session';
import {
  countSaves, createTicket, enterEdit, errors, expectShown, expectViewMode, head, markNoReload, moveTo, openTicket, pick,
  quick, row, save, stepButton, type, uniqueSubject,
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

test('Q4. a refused move opens Quick edit with the status picked and the reason', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Refused') });
  const noReload = await markNoReload(page);

  await stepButton(page, 'Resolved').click(); // Resolved needs an estimated time
  await expect(errors(page)).toContainText('Estimated time cannot be blank');
  await expect(row(page, 'status')).toHaveClass(/ie-changed/);
  await expect(row(page, 'status').locator('.ie-control select option:checked')).toHaveText('Resolved');
  await expect(row(page, 'status').locator('.ie-was')).toHaveText('was New');

  const other = await as('karim');
  await openTicket(other, id);
  await expectShown(other, 'status', 'New');

  await type(page, 'estimated-hours', '3');
  await save(page);
  await expectViewMode(page);
  await expectShown(page, 'status', 'Resolved');
  await expectShown(page, 'estimated-hours', '3:00 h');
  await noReload();
});

test('Q6. a move after someone else\'s change overwrites nothing', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Stale') });

  const other = await as('karim');
  await openTicket(other, id);
  await pick(other, 'priority', 'High');
  await save(other);
  await expectViewMode(other);

  await stepButton(page, 'Assigned').click();
  await expect(errors(page)).toContainText('Someone else changed this ticket');
  const after = await as('karim');
  await openTicket(after, id);
  await expectShown(after, 'status', 'New');
  await expectShown(after, 'priority', 'High');
});

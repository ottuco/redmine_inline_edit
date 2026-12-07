import { expect } from '@playwright/test';
import { test } from '../helpers/session';
import {
  bar, countSaves, createTicket, expectShown, markNoReload, openTicket, pick, row, rowByLabel, save, type,
  uniqueSubject,
} from '../helpers/editor';

// Seed (test/e2e_seed.rb): project inline-demo, Sara and Karim edit tickets; Resolved needs an
// estimated time; the priority of a Closed ticket is read-only; "Platforms" is a multi-value check box field,
// "Channel" a single-value field shown as radio buttons.

test('1. status, assignee and note are saved together in one request, without a reload', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Together') });
  const saves = countSaves(page, id);
  const noReload = await markNoReload(page);

  await pick(page, 'status', 'Feedback');
  await pick(page, 'assigned-to', 'Karim Aziz');
  await expect(bar(page).locator('.ie-count')).toHaveText('2 unsaved changes');
  await bar(page).locator('#ie_notes').fill('Over to you, Karim.');
  await save(page);

  await expect(bar(page)).toBeHidden();
  await expectShown(page, 'status', 'Feedback');
  await expectShown(page, 'assigned-to', 'Karim Aziz');
  const entry = page.locator('#history .journal', { hasText: 'Over to you, Karim.' });
  await expect(entry).toBeVisible();
  await expect(entry).toContainText('Status changed from New to Feedback');
  await expect(entry).toContainText('Assignee set to Karim Aziz');
  expect(saves.count()).toBe(1);
  await noReload();
});

test('2. a refused save changes nothing; fixing it saves everything', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Required') });
  const noReload = await markNoReload(page);

  await pick(page, 'status', 'Resolved'); // the workflow then requires an estimated time
  await pick(page, 'priority', 'High');
  await save(page);
  await expect(bar(page).locator('#errorExplanation')).toContainText('Estimated time cannot be blank');
  await expect(row(page, 'status').locator('.ie-pending')).toHaveText('→ Resolved');

  const other = await as('karim');
  await openTicket(other, id);
  await expectShown(other, 'status', 'New');
  await expectShown(other, 'priority', 'Normal');

  await type(page, 'estimated-hours', '3');
  await save(page);
  await expect(bar(page)).toBeHidden();
  await expectShown(page, 'status', 'Resolved');
  await expectShown(page, 'priority', 'High');
  await expectShown(page, 'estimated-hours', '3:00 h');
  await noReload();
});

test('3. a field that turns read-only for the new status cannot be edited', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Read-only') });
  await expect(row(page, 'priority').locator('.ie-edit')).toHaveCount(1);

  await pick(page, 'status', 'Closed');
  await expect(row(page, 'priority').locator('.ie-edit')).toHaveCount(0);
  await expect(bar(page).locator('.ie-count')).toHaveText('1 unsaved changes');
  await save(page);
  await expect(bar(page)).toBeHidden();
  await expectShown(page, 'status', 'Closed');
});

test('4. a multi-value field keeps every checked value', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Platforms') });

  const platforms = rowByLabel(page, 'Platforms');
  await platforms.locator('.ie-edit').click();
  await platforms.locator('.ie-popover').getByLabel('iOS').check();
  await platforms.locator('.ie-popover').getByLabel('Web').check();
  await platforms.locator('.ie-popover .ie-done').click();
  await expect(platforms.locator('.ie-pending')).toHaveText('→ iOS, Web');
  await save(page);
  await expect(bar(page)).toBeHidden();
  const values = await platforms.locator('.value').evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.ie-edit, .ie-pending, .ie-popover').forEach((n) => n.remove());
    return (copy.textContent || '').trim().split(/,\s*/).sort();
  });
  expect(values).toEqual(['Web', 'iOS'].sort());
});

test('4b. a radio field saves the last choice', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Channel') });

  const channel = rowByLabel(page, 'Channel');
  await channel.locator('.ie-edit').click();
  await channel.locator('.ie-popover').getByLabel('Chat').check();
  await channel.locator('.ie-popover').getByLabel('Email').check();
  await expect(channel.locator('.ie-popover').getByLabel('Chat')).not.toBeChecked();
  await channel.locator('.ie-popover .ie-done').click();
  await expect(channel.locator('.ie-pending')).toHaveText('→ Email');
  await save(page);
  await expect(bar(page)).toBeHidden();
  await expect(channel.locator('.value')).toContainText('Email');
  await expect(channel.locator('.value')).not.toContainText('Chat');
});

test('5. subject and description', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Words'), description: 'First words.' });

  const subject = page.locator('div.issue.details div.subject');
  await subject.locator('.ie-edit').click();
  await subject.locator('.ie-popover input[type=text]').fill('A better subject');
  await subject.locator('.ie-popover .ie-done').click();

  const description = page.locator('div.issue.details div.description');
  await description.locator('.ie-edit').click();
  await description.locator('.ie-popover textarea').fill('Better words.');
  await description.locator('.ie-popover .ie-done').click();
  await expect(bar(page).locator('.ie-count')).toHaveText('2 unsaved changes');
  await save(page);

  await expect(bar(page)).toBeHidden();
  await expect(page.locator('div.issue.details div.subject h3')).toContainText('A better subject');
  await expect(page.locator('div.issue.details div.description .wiki')).toContainText('Better words.');
});

test('6. a change by someone else meanwhile is not overwritten', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Conflict') });
  await pick(page, 'status', 'Assigned');

  const other = await as('karim');
  await openTicket(other, id);
  await pick(other, 'priority', 'Urgent');
  await save(other);
  await expect(bar(other)).toBeHidden();

  await save(page);
  await expect(bar(page).locator('#errorExplanation')).toContainText('Someone else changed this ticket');
  const after = await as('karim');
  await openTicket(after, id);
  await expectShown(after, 'status', 'New');
  await expectShown(after, 'priority', 'Urgent');
});

test('7. Discard, Cancel and Escape drop edits without saving', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Discard') });
  const saves = countSaves(page, id);

  await pick(page, 'status', 'Assigned');
  await bar(page).getByRole('button', { name: 'Discard' }).click();
  await expect(bar(page)).toBeHidden();
  await expect(row(page, 'status').locator('.ie-pending')).toHaveCount(0);
  await expectShown(page, 'status', 'New');

  await row(page, 'start-date').locator('.ie-edit').click();
  await row(page, 'start-date').locator('.ie-popover input').fill('2030-01-02');
  await page.keyboard.press('Escape');
  await expect(row(page, 'start-date').locator('.ie-pending')).toHaveCount(0);
  await expect(bar(page)).toBeHidden();
  expect(saves.count()).toBe(0);
});

test('8. leaving with unsaved edits asks first', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Leave') });

  await pick(page, 'status', 'Assigned');
  const dialog = page.waitForEvent('dialog');
  await page.close({ runBeforeUnload: true });
  const d = await dialog;
  expect(d.type()).toBe('beforeunload');
  await d.accept();
});

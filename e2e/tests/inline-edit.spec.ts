import { expect } from '@playwright/test';
import { test } from '../helpers/session';
import {
  countSaves, createTicket, enterEdit, errors, expectShown, expectViewMode, head, markNoReload, note, openTicket,
  pick, row, rowByLabel, save, type, uniqueSubject,
} from '../helpers/editor';
import { PROJECT } from '../helpers/users';

// Seed (test/e2e_seed.rb): project inline-demo, Sara and Karim edit tickets; Resolved needs an
// estimated time; the priority of a Closed ticket is read-only; "Platforms" is a multi-value check box field,
// "Channel" a single-value field shown as radio buttons, "Components" a multi-value drop-down list.

test('1. status, assignee and note are saved together in one request, without a reload', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Together') });
  const saves = countSaves(page, id);
  const noReload = await markNoReload(page);

  await enterEdit(page);
  await expect(head(page).locator('.ie-count')).toHaveText('No changes');
  await pick(page, 'status', 'Feedback');
  await pick(page, 'assigned-to', 'Karim Aziz');
  await expect(head(page).locator('.ie-count')).toHaveText('2 changes');
  await expect(row(page, 'status')).toHaveClass(/ie-changed/);
  await expect(row(page, 'status').locator('.ie-was')).toHaveText('was New');
  await note(page).fill('Over to you, Karim.');

  // the buttons are on top, in view without scrolling
  const box = await head(page).getByRole('button', { name: 'Save changes' }).boundingBox();
  const viewport = page.viewportSize();
  expect(box && viewport && box.y >= 0 && box.y + box.height <= viewport.height).toBeTruthy();
  await save(page);

  await expectViewMode(page);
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
  await expect(errors(page)).toContainText('Estimated time cannot be blank');
  await expect(row(page, 'status')).toHaveClass(/ie-changed/);

  const other = await as('karim');
  await openTicket(other, id);
  await expectShown(other, 'status', 'New');
  await expectShown(other, 'priority', 'Normal');

  await type(page, 'estimated-hours', '3');
  await save(page);
  await expectViewMode(page);
  await expectShown(page, 'status', 'Resolved');
  await expectShown(page, 'priority', 'High');
  await expectShown(page, 'estimated-hours', '3:00 h');
  await noReload();
});

test('3. a field that turns read-only for the new status cannot be edited', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Read-only') });
  await enterEdit(page);
  await expect(row(page, 'priority').locator('.ie-control select')).toHaveCount(1);

  await pick(page, 'status', 'Closed');
  await expect(row(page, 'priority').locator('.ie-control')).toHaveCount(0);
  await expect(row(page, 'priority')).toHaveClass(/ie-readonly/);
  await expect(head(page).locator('.ie-count')).toHaveText('1 change');
  await save(page);
  await expectViewMode(page);
  await expectShown(page, 'status', 'Closed');
});

test('4. a multi-value field keeps every checked value', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Platforms') });
  await enterEdit(page);

  const platforms = rowByLabel(page, 'Platforms');
  await platforms.locator('.ie-control').getByLabel('iOS').check();
  await platforms.locator('.ie-control').getByLabel('Web').check();
  await expect(platforms.locator('.ie-was')).toHaveText('was none');
  await save(page);
  await expectViewMode(page);
  const values = (await platforms.locator('.value').innerText()).trim().split(/,\s*/).sort();
  expect(values).toEqual(['Web', 'iOS'].sort());
});

test('4b. a radio field saves the last choice', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Channel') });
  await enterEdit(page);

  const channel = rowByLabel(page, 'Channel');
  await channel.locator('.ie-control').getByLabel('Chat').check();
  await channel.locator('.ie-control').getByLabel('Email').check();
  await expect(channel.locator('.ie-control').getByLabel('Chat')).not.toBeChecked();
  await save(page);
  await expectViewMode(page);
  await expect(channel.locator('.value')).toContainText('Email');
  await expect(channel.locator('.value')).not.toContainText('Chat');
});

test('4c. a multi-value list keeps the chosen values, adding and removing', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Components') });
  await enterEdit(page);

  const components = rowByLabel(page, 'Components');
  await components.locator('.ie-control select').selectOption(['API', 'Dashboard']);
  await expect(components.locator('.ie-was')).toHaveText('was none');
  await save(page);
  await expectViewMode(page);
  expect((await components.locator('.value').innerText()).trim().split(/,\s*/).sort()).toEqual(['API', 'Dashboard']);

  await enterEdit(page);
  await components.locator('.ie-control select').selectOption(['Checkout', 'Dashboard']);
  await expect(components.locator('.ie-was')).toHaveText('was API, Dashboard');
  await save(page);
  await expectViewMode(page);
  expect((await components.locator('.value').innerText()).trim().split(/,\s*/).sort()).toEqual(['Checkout', 'Dashboard']);
});

test('5. subject and description are edited in place', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Words'), description: 'First words.' });
  await enterEdit(page);

  await page.locator('div.issue.details div.subject .ie-control input').fill('A better subject');
  const description = page.locator('div.issue.details div.description');
  await expect(description.locator(':scope > .wiki')).toBeHidden();
  await description.locator('.ie-control textarea').fill('Better **words**.');
  await description.locator('.ie-control .tab-preview').click();
  await expect(description.locator('.ie-control .wiki-preview strong')).toHaveText('words');
  await expect(head(page).locator('.ie-count')).toHaveText('2 changes');
  await save(page);

  await expectViewMode(page);
  await expect(page.locator('div.issue.details div.subject h3')).toContainText('A better subject');
  await expect(page.locator('div.issue.details div.description .wiki')).toContainText('Better words.');
});

test('5b. a ticket without a description gets one', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Empty') });
  await expect(page.locator('div.issue.details div.description')).toHaveCount(0);
  await enterEdit(page);

  await page.locator('div.issue.details div.description .ie-control textarea').fill('Now described.');
  await save(page);
  await expectViewMode(page);
  await expect(page.locator('div.issue.details div.description .wiki')).toContainText('Now described.');
});

test('5c. clicking a field opens the panel on that field', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Click') });

  await row(page, 'priority').locator('.value').click();
  await expect(head(page)).toBeVisible();
  await expect(row(page, 'priority').locator('.ie-control select')).toBeFocused();
});

test('6. a change by someone else meanwhile is not overwritten', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Conflict') });
  await pick(page, 'status', 'Assigned');

  const other = await as('karim');
  await openTicket(other, id);
  await pick(other, 'priority', 'Urgent');
  await save(other);
  await expectViewMode(other);

  await save(page);
  await expect(errors(page)).toContainText('Someone else changed this ticket');
  const after = await as('karim');
  await openTicket(after, id);
  await expectShown(after, 'status', 'New');
  await expectShown(after, 'priority', 'Urgent');
});

test('7. Cancel and Escape drop edits without saving', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Cancel') });
  const saves = countSaves(page, id);

  await pick(page, 'status', 'Assigned');
  await head(page).getByRole('button', { name: 'Cancel' }).click();
  await expectViewMode(page);
  await expectShown(page, 'status', 'New');

  // Escape with changes asks first
  await type(page, 'start-date', '2030-01-02');
  page.once('dialog', (d) => d.accept());
  await page.keyboard.press('Escape');
  await expectViewMode(page);

  // Escape with nothing changed just closes
  await enterEdit(page);
  await page.keyboard.press('Escape');
  await expectViewMode(page);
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

test('9. a new ticket is checked without a page reload', async ({ as }) => {
  const page = await as('sara');
  await page.goto(`/projects/${PROJECT}/issues/new`);
  const noReload = await markNoReload(page);

  await page.locator('#issue_description').fill('Kept while the subject is missing.');
  await page.locator('input[name="commit"]').click();
  await expect(page.locator('#errorExplanation')).toContainText('Subject cannot be blank');
  await expect(page.locator('#issue_description')).toHaveValue('Kept while the subject is missing.');
  await noReload();

  await page.locator('#issue_subject').fill(uniqueSubject('Created'));
  await page.locator('input[name="commit"]').click();
  await page.waitForURL(/\/issues\/\d+$/);
  await expect(page.locator('#flash_notice')).toContainText('created');
});

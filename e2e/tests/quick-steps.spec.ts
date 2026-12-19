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
  await pick(page, 'assigned-to', 'Karim Aziz'); // a status rule may ask for someone else to act on Feedback
  await save(page);
  await expectViewMode(page);
  await expectShown(page, 'status', 'Feedback');

  await expect(stepButton(page, 'Closed')).toHaveCount(0);
  await quick(page).locator('.ie-move').click();
  await expect(quick(page).locator('.ie-menu button', { hasText: 'Closed' })).toHaveCount(0);
});

test('Q3. Move to... lists the other allowed statuses and saves', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Menu') });
  const saves = countSaves(page, id);
  const noReload = await markNoReload(page);

  await quick(page).locator('.ie-move').click();
  // the seed's other statuses, never the current one or the step targets; more may exist where other plugins seed
  const items = quick(page).locator('.ie-menu button');
  await expect(items.filter({ hasText: 'Feedback' })).toHaveCount(1);
  await expect(items.filter({ hasText: 'Closed' })).toHaveCount(1);
  expect((await items.allTextContents()).filter((t) => ['New', 'Assigned', 'Resolved'].includes(t.trim()))).toEqual([]);
  await moveTo(page, 'Closed'); // no status rule asks anything for Closed

  await expectShown(page, 'status', 'Closed');
  await expect(history(page).last()).toContainText('Status changed from New to Closed');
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

test('Q7. with Redmine\'s Edit form open, a step sets its status instead of saving', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('EditForm') });
  const saves = countSaves(page, id);
  await page.locator('#content .contextual a', { hasText: 'Edit' }).first().click();
  await expect(page.locator('#update')).toBeVisible();
  await page.locator('#issue_notes').fill('My reply, not lost.');

  await stepButton(page, 'Assigned').click();
  await page.waitForTimeout(1500); // a save, if one were sent, would have landed by now
  await expect(page.locator('#update #issue_status_id option:checked')).toHaveText('Assigned');
  await expect(page.locator('#issue_notes')).toHaveValue('My reply, not lost.');
  expect(saves.count()).toBe(0);
});

test('Q8. the Move to... menu does not save on an arrow key', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Keys') });
  const saves = countSaves(page, id);
  await quick(page).locator('.ie-move').focus();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(500);
  expect(saves.count()).toBe(0);
  await expectShown(page, 'status', 'New');
});

test('Q9. no second move starts while a refused one opens the panel', async ({ as }) => {
  const page = await as('sara');
  const id = await createTicket(page, { subject: uniqueSubject('Race') });
  const saves = countSaves(page, id);
  // slow down Redmine's form refreshes, so the panel takes a while to open after the refusal
  await page.route(/\/issues\/\d+\/edit\.js/, async (route) => { await new Promise((r) => setTimeout(r, 800)); await route.continue(); });

  await stepButton(page, 'Resolved').click(); // refused: Resolved needs an estimated time
  await expect.poll(() => saves.count()).toBe(1);
  await stepButton(page, 'Assigned').click({ force: true });
  await expect(errors(page)).toContainText('Estimated time cannot be blank');
  await page.waitForTimeout(1000);
  expect(saves.count()).toBe(1);
});

test('Q10. the buttons do not cover the fields', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Layout') });
  const bar = await page.locator('div.issue.details .ie-bar').boundingBox();
  const rows = page.locator('div.issue.details .attributes .attribute');
  for (let i = 0; i < Math.min(await rows.count(), 4); i += 1) {
    const r = await rows.nth(i).boundingBox();
    const overlaps = bar && r && bar.x < r.x + r.width && r.x < bar.x + bar.width && bar.y < r.y + r.height && r.y < bar.y + bar.height;
    expect(overlaps, `bar overlaps field row ${i}`).toBeFalsy();
  }
});

test('Q11. the buttons sit in the top action bar, not over the fields', async ({ as }) => {
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Bar') });
  await expect(quick(page)).toBeVisible();
  await expect(page.locator('div.issue.details .ie-quick')).toHaveCount(0);
  await expect(page.locator('#content > .contextual .ie-quick')).toHaveCount(1); // the top bar only
});

// A stand-in for plugins whose script sits in the Edit form and decorates the page when it runs (one adds a
// Reply link to each action bar and, for newest-first history, moves the Edit form into the history).
const decorator = (newestFirst: boolean) => `$(function () {
  $('#content > .contextual').each(function () { $('<a class="fake-reply" href="#">Reply</a>').prependTo(this); });
  ${newestFirst ? "if ($('#history').length) $('#update').prependTo($('#history'));" : ''}
});`;

for (const newestFirst of [false, true]) test(`Q12. page scripts run again after a save without doubling what they add${newestFirst ? ' (history newest first)' : ''}`, async ({ as }) => {
  const DECORATOR = decorator(newestFirst);
  const page = await as('sara');
  await createTicket(page, { subject: uniqueSubject('Decorated') });
  // the page as loaded: the script inside the Edit form runs once
  await page.evaluate((code) => {
    const s = document.createElement('script');
    s.textContent = code;
    document.querySelector('#update')!.appendChild(s);
  }, DECORATOR);
  // every page a save brings back carries the same script in its Edit form
  await page.route(/\/issues\/\d+$/, async (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue();
    const res = await route.fetch();
    const html = await res.text();
    const body = html.replace(/<div id="update"[^>]*>/, (m) => `${m}<script>${DECORATOR}</script>`);
    await route.fulfill({ response: res, body });
  });
  const bars = await page.locator('#content > .contextual').count();
  await expect(page.locator('.fake-reply')).toHaveCount(bars);

  await stepButton(page, 'Assigned').click(); // a save that redraws the page parts
  await expectShown(page, 'status', 'Assigned');
  await expect(page.locator('.fake-reply')).toHaveCount(bars);
  await expect(page.locator('#update form#issue-form')).toHaveCount(1);

  await pick(page, 'priority', 'High'); // and the panel's own save
  await save(page);
  await expectViewMode(page);
  await expectShown(page, 'priority', 'High');
  await expect(page.locator('.fake-reply')).toHaveCount(bars);
  await expect(page.locator('#update form#issue-form')).toHaveCount(1);
});

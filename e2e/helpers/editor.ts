import { expect, type Page } from '@playwright/test';
import { PROJECT } from './users';

let counter = 0;

// A subject nobody else uses, so tests (and repeated runs) find their own ticket.
export function uniqueSubject(label: string): string {
  counter += 1;
  return `${label} ${Date.now().toString(36)}${counter}`;
}

// Creates a ticket through the new-ticket form; the ticket page is open afterwards. Returns its id.
export async function createTicket(page: Page, opts: { subject: string; description?: string }): Promise<number> {
  await page.goto(`/projects/${PROJECT}/issues/new`);
  await page.locator('#issue_subject').fill(opts.subject);
  if (opts.description) await page.locator('#issue_description').fill(opts.description);
  await page.locator('input[name="commit"]').click();
  await page.waitForURL(/\/issues\/\d+$/);
  await expect(page.locator('.ie-head')).toHaveCount(0);
  return Number(new URL(page.url()).pathname.split('/').pop());
}

export async function openTicket(page: Page, id: number): Promise<void> {
  await page.goto(`/issues/${id}`);
  await expect(page.locator('div.issue.details')).toBeVisible();
}

// One attribute row of the details block (by its class: status, priority, assigned-to, cf_N...)
export const row = (page: Page, cls: string) => page.locator(`div.issue.details .attribute.${cls}`);
export const rowByLabel = (page: Page, label: string) =>
  page.locator('div.issue.details .attribute', { has: page.locator('.label', { hasText: label }) });

// The edit panel's head: title, change count, Cancel, Save and the errors of a refused save.
export const head = (page: Page) => page.locator('.ie-head');
export const errors = (page: Page) => head(page).locator('.ie-errors #errorExplanation');
export const note = (page: Page) => page.locator('#ie_notes');

// The value a row shows in view mode.
export async function shown(page: Page, cls: string): Promise<string> {
  return row(page, cls).locator('.value').evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.ie-control, .ie-was').forEach((n) => n.remove());
    return (copy.textContent || '').trim();
  });
}
export const expectShown = (page: Page, cls: string, value: string) => expect.poll(() => shown(page, cls)).toBe(value);

export async function expectViewMode(page: Page): Promise<void> {
  await expect(head(page)).toHaveCount(0);
}

// Waits for Redmine's form refresh (after a status change) to land: the panel's controls are rebuilt then.
export async function formIdle(page: Page): Promise<void> {
  await page.waitForFunction(() => {
    const jq = (window as unknown as { jQuery?: { active: number } }).jQuery;
    return !jq || jq.active === 0;
  });
}

// Opens the edit panel with the Edit button (no-op when it is open).
export async function enterEdit(page: Page): Promise<void> {
  if ((await head(page).count()) === 0) await page.locator('div.issue.details .ie-start').click();
  await expect(head(page)).toBeVisible();
}

// Picks an option in a row's select.
export async function pick(page: Page, cls: string, label: string): Promise<void> {
  await enterEdit(page);
  await row(page, cls).locator('.ie-control select').selectOption({ label });
  await formIdle(page);
}

// Types into a row's input.
export async function type(page: Page, cls: string, value: string): Promise<void> {
  await enterEdit(page);
  await row(page, cls).locator('.ie-control input:not([type=hidden])').first().fill(value);
}

export async function save(page: Page): Promise<void> {
  await head(page).getByRole('button', { name: 'Save changes' }).click();
}

// Counts the saves the page sends (POST to the ticket URL), not Redmine's form refreshes (edit.js).
export function countSaves(page: Page, id: number): { count: () => number } {
  let n = 0;
  page.on('request', (r) => {
    if (r.method() === 'POST' && new URL(r.url()).pathname === `/issues/${id}`) n += 1;
  });
  return { count: () => n };
}

// Marks the window; a page reload would drop the mark and fail the returned check.
export async function markNoReload(page: Page): Promise<() => Promise<void>> {
  await page.evaluate(() => ((window as unknown as { __noReload: number }).__noReload = 1));
  return async () => {
    expect(await page.evaluate(() => (window as unknown as { __noReload?: number }).__noReload)).toBe(1);
  };
}

// The quick status buttons (main next steps) and the Move to... menu next to Quick edit.
// in the ticket's top action bar (Reply, Edit, Log time...)
export const quick = (page: Page) => page.locator('#content > .contextual').first().locator('.ie-quick');
export const stepButton = (page: Page, label: string) => quick(page).locator('.ie-step', { hasText: label });
export async function moveTo(page: Page, label: string): Promise<void> {
  const open = quick(page).locator('.ie-move');
  if ((await open.getAttribute('aria-expanded')) !== 'true') await open.click();
  await quick(page).locator('.ie-menu button', { hasText: label }).click();
}

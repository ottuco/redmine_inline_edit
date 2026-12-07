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
  await expect(page.locator('#ie-bar')).toHaveCount(0);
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

// The value a row shows, without the editor's pencil, mark and popover.
export async function shown(page: Page, cls: string): Promise<string> {
  return row(page, cls).locator('.value').evaluate((el) => {
    const copy = el.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('.ie-edit, .ie-pending, .ie-popover').forEach((n) => n.remove());
    return (copy.textContent || '').trim();
  });
}
export const expectShown = (page: Page, cls: string, value: string) => expect.poll(() => shown(page, cls)).toBe(value);

// Picks an option in a row's inline editor (a single select saves into the form and closes).
export async function pick(page: Page, cls: string, label: string): Promise<void> {
  const r = row(page, cls);
  await r.locator('.ie-edit').click();
  await r.locator('.ie-popover select').selectOption({ label });
  await expect(r.locator('.ie-popover')).toHaveCount(0);
  await expect(r.locator('.ie-pending')).toHaveText(`→ ${label}`);
}

// Types into a row's inline editor and closes it with Done.
export async function type(page: Page, cls: string, value: string): Promise<void> {
  const r = row(page, cls);
  await r.locator('.ie-edit').click();
  await r.locator('.ie-popover input:not([type=hidden])').first().fill(value);
  await r.locator('.ie-popover .ie-done').click();
}

export const bar = (page: Page) => page.locator('#ie-bar');

export async function save(page: Page): Promise<void> {
  await bar(page).getByRole('button', { name: 'Save' }).click();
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

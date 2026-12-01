import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';

const quote = (carrierName: string, freightCharges = '100') => ({ carrierName, freightCharges, originCharges: '10', destinationCharges: '20', transitTimeDays: 7, validUntil: '2027-01-10' });
const timestamp = (delta: number) => new Date(Date.now() + delta).toISOString();
const localInput = (delta: number) => {
  const date = new Date(Date.now() + delta);
  return new Date(date.getTime() + 330 * 60_000).toISOString().slice(0, 16);
};
async function create(request: APIRequestContext, overrides: Record<string, unknown> = {}) {
  const response = await request.post('/api/rfqs', { data: {
    referenceId: `QA-${randomUUID().slice(0, 8)}`, name: 'Mumbai to Dubai · Ocean freight',
    bidStartAt: timestamp(-120_000), bidCloseAt: timestamp(240_000), forcedCloseAt: timestamp(1_200_000),
    serviceDate: '2027-01-05', triggerWindowMinutes: 10, extensionMinutes: 1, triggerType: 'BID_RECEIVED', ...overrides,
  } });
  expect(response.status(), await response.text()).toBe(201);
  return response.json();
}
async function detail(request: APIRequestContext, id: string) { return (await request.get(`/api/rfqs/${id}`)).json(); }
async function submit(page: Page, name: string, freight = '100') {
  const form = page.getByRole('form', { name: 'Submit supplier quote' });
  if (!(await form.isVisible())) {
    await page.getByRole('button', { name: 'Submit quote', exact: true }).click();
  }
  await form.getByLabel('Carrier name').fill(name);
  await form.getByLabel('Freight charges', { exact: true }).fill(freight);
  await form.getByLabel('Origin charges', { exact: true }).fill('10');
  await form.getByLabel('Destination charges', { exact: true }).fill('20');
  await form.getByLabel('Transit time').fill('7');
  await form.getByLabel('Quote valid until').fill('2027-01-10');
  const pending = page.waitForResponse(response => response.url().endsWith('/bids') && response.request().method() === 'POST');
  await form.getByRole('button', { name: 'Confirm submission' }).click();
  return pending;
}
async function fillRfq(page: Page, reference: string) {
  await page.getByLabel('RFQ name', { exact: true }).fill('Chennai to Singapore · Air freight');
  await page.getByLabel('Reference ID').fill(reference);
  await page.getByLabel('Pickup / service date').fill('2027-01-05');
  await page.getByLabel('Bid start date & time', { exact: true }).fill(localInput(-120_000));
  await page.getByLabel('Bid close date & time', { exact: true }).fill(localInput(600_000));
  await page.getByLabel('Forced bid close date & time', { exact: true }).fill(localInput(1_200_000));
}

test.beforeEach(async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  (page as Page & { errors: string[] }).errors = errors;
});
test.afterEach(async ({ page }) => {
  expect((page as Page & { errors: string[] }).errors, 'Unexpected browser JavaScript errors').toEqual([]);
});

test('RFQ creation, required fields, invalid timing, and duplicate references', async ({ page }) => {
  const reference = `UI-${randomUUID().slice(0, 8)}`;
  await page.goto('/');
  const createButton = page.getByRole('button', { name: 'Create RFQ', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Create RFQ' });
  const submitRfq = dialog.getByRole('button', { name: 'Create RFQ', exact: true });
  await expect(createButton).toHaveCount(1);
  await createButton.click();
  await submitRfq.click();
  expect(await page.getByLabel('RFQ name', { exact: true }).evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true);
  await fillRfq(page, reference);
  await page.getByLabel('Forced bid close date & time', { exact: true }).fill(localInput(600_000));
  await submitRfq.click();
  await expect(page.getByText('Forced close must be strictly after bid close')).toBeVisible();
  await page.getByLabel('Forced bid close date & time', { exact: true }).fill(localInput(1_200_000));
  await page.getByLabel('Extension trigger', { exact: true }).selectOption('L1_CHANGE');
  await submitRfq.click();
  await expect(page).toHaveURL(/\/rfqs\/[\da-f-]{36}$/);
  await expect(page.getByRole('heading', { name: 'Chennai to Singapore · Air freight' })).toBeVisible();
  await expect(page.getByText('Lowest bidder (L1) change', { exact: true })).toBeVisible();
  await page.getByRole('navigation').getByRole('link', { name: 'Auctions' }).click();
  await createButton.click();
  await fillRfq(page, reference);
  await submitRfq.click();
  await expect(page.getByText('Choose a unique reference ID')).toBeVisible();
});

test('quotes, decimal totals, repeat-bid validation, rankings, history, extensions, and cross-tab polling', async ({ page, request, context }) => {
  const rfq = await create(request, { bidCloseAt: timestamp(45_000), forcedCloseAt: timestamp(135_000) });
  await page.goto(`/rfqs/${rfq.id}`);
  const observer = await context.newPage();
  await observer.goto(`/rfqs/${rfq.id}`);
  expect((await submit(page, 'Bluewater Logistics')).status()).toBe(201);
  await expect(page.getByRole('status')).toContainText('extended');
  let current = await detail(request, rfq.id);
  expect(new Date(current.currentCloseAt).getTime() - new Date(rfq.currentCloseAt).getTime()).toBe(60_000);
  expect((await submit(page, 'bluewater logistics', '90')).status()).toBe(201);
  current = await detail(request, rfq.id);
  expect(current.currentCloseAt).toBe(rfq.forcedCloseAt);
  expect((await submit(page, 'BLUEWATER LOGISTICS', '90')).status()).toBe(409);
  await expect(page.getByRole('main').getByRole('alert')).toContainText('lower than your previous quote');
  expect((await submit(page, 'Harborline Freight', '80.10')).status()).toBe(201);
  const table = page.getByRole('table', { name: 'Supplier rankings', exact: true });
  await expect(table.locator('tbody tr').first()).toContainText('Harborline Freight');
  await expect(table.locator('tbody tr').first()).toContainText('110.10');
  await expect(table.locator('tbody tr').nth(1)).toContainText('Bluewater Logistics');
  await expect(observer.getByRole('table', { name: 'Supplier rankings', exact: true }).locator('tbody tr')).toHaveCount(2);
  current = await detail(request, rfq.id);
  expect(current.bids).toHaveLength(3);
  expect(current.activityLogs.filter((log: { eventType: string }) => log.eventType === 'TIME_EXTENDED')).toHaveLength(2);
  await page.getByRole('button', { name: 'Bid history' }).click();
  await expect(page.getByRole('table', { name: 'Bid history', exact: true }).locator('tbody tr')).toHaveCount(3);
  await expect(page.getByText('All submissions · newest first')).toBeVisible();
  await observer.close();
});

for (const trigger of ['ANY_RANK_CHANGE', 'L1_CHANGE']) {
  test(`${trigger}: extend only for the selected ranking change`, async ({ page, request }) => {
    const rfq = await create(request, { triggerType: trigger });
    await page.goto(`/rfqs/${rfq.id}`);
    for (const [name, price] of [['Atlas Cargo', '100'], ['Bay Freight', '120'], ['Coastline', '130']]) {
      const response = await submit(page, name, price);
      expect((await response.json()).extended).toBe(false);
    }
    expect((await (await submit(page, 'Coastline', '110')).json()).extended).toBe(trigger === 'ANY_RANK_CHANGE');
    expect((await (await submit(page, 'Bay Freight', '90')).json()).extended).toBe(true);
    await expect(page.getByRole('table', { name: 'Supplier rankings', exact: true }).locator('tbody tr').first()).toContainText('Bay Freight');
    const current = await detail(request, rfq.id);
    const extensions = current.activityLogs.filter((log: { eventType: string }) => log.eventType === 'TIME_EXTENDED');
    expect(extensions).toHaveLength(trigger === 'ANY_RANK_CHANGE' ? 2 : 1);
    expect(extensions[0].reason).toMatch(trigger === 'ANY_RANK_CHANGE' ? /ranking changed/ : /L1.*changed/);
  });
}

test('outside trigger window and equal-price ranking are deterministic', async ({ page, request }) => {
  const rfq = await create(request, { bidCloseAt: timestamp(1_200_000), forcedCloseAt: timestamp(2_400_000) });
  await page.goto(`/rfqs/${rfq.id}`);
  expect((await (await submit(page, 'Early Carrier')).json()).extended).toBe(false);
  expect((await (await submit(page, 'Later Carrier')).json()).extended).toBe(false);
  const table = page.getByRole('table', { name: 'Supplier rankings', exact: true });
  await expect(table.locator('tbody tr').first()).toContainText('Early Carrier');
  await expect(table.locator('tbody tr').nth(1)).toContainText('Later Carrier');
  const current = await detail(request, rfq.id);
  expect(current.currentCloseAt).toBe(rfq.currentCloseAt);
  expect(current.activityLogs).toHaveLength(2);
});

test('scheduled auction opens, then closes normally with bidding disabled', async ({ page, request }) => {
  const rfq = await create(request, { bidStartAt: timestamp(4_000), bidCloseAt: timestamp(9_000), triggerType: 'L1_CHANGE' });
  await page.goto(`/rfqs/${rfq.id}`);
  const button = page.getByRole('button', { name: 'Submit quote', exact: true });
  await expect(button).toBeDisabled();
  await expect(page.getByText('Bidding starts in', { exact: true })).toBeVisible();
  await expect(button).toBeEnabled({ timeout: 8_000 });
  await expect(page.getByText('Bidding complete', { exact: true })).toBeVisible({ timeout: 12_000 });
  await expect(button).toBeDisabled();
  await expect(page.locator('.badge')).toHaveText('Closed');
  expect((await request.post(`/api/rfqs/${rfq.id}/bids`, { data: quote('Too late') })).status()).toBe(409);
});

test('extension reaches forced close, then rejects all later bids', async ({ page, request }) => {
  const rfq = await create(request, { bidCloseAt: timestamp(5_000), forcedCloseAt: timestamp(9_000) });
  // Place the qualifying bid immediately through the public API, then observe closure in the browser.
  const bid = await request.post(`/api/rfqs/${rfq.id}/bids`, { data: quote('Final Mile') });
  expect(bid.status()).toBe(201);
  expect((await bid.json()).currentCloseAt).toBe(rfq.forcedCloseAt);
  await page.goto(`/rfqs/${rfq.id}`);
  await expect(page.locator('.badge')).toHaveText('Active');
  await expect(page.getByText('Auction extended', { exact: true })).toBeVisible();
  await expect(page.locator('.badge')).toHaveText('Force Closed', { timeout: 14_000 });
  await expect(page.getByRole('button', { name: 'Submit quote', exact: true })).toBeDisabled();
  expect((await request.post(`/api/rfqs/${rfq.id}/bids`, { data: quote('After deadline') })).status()).toBe(409);
});

test('listing filters, route refresh, missing records, and network recovery', async ({ page, request }) => {
  const active = await create(request, { name: `Active ${randomUUID().slice(0, 8)}` });
  const closed = await create(request, { name: `Closed ${randomUUID().slice(0, 8)}`, bidCloseAt: timestamp(-1000) });
  await page.goto('/');
  await page.getByRole('button', { name: 'Closed', exact: true }).click();
  await expect(page.getByRole('link', { name: closed.name, exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: active.name, exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Active', exact: true }).click();
  await page.getByRole('link', { name: active.name, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/rfqs/${active.id}$`));
  await page.reload();
  await expect(page.getByRole('heading', { name: active.name })).toBeVisible();
  await page.route(`**/api/rfqs/${active.id}`, route => route.fulfill({ status: 503, json: { message: 'Test connection interrupted' } }));
  await expect(page.getByRole('main').getByRole('alert')).toContainText('Displayed data may be out of date');
  await page.unroute(`**/api/rfqs/${active.id}`);
  await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
  await page.goto(`/rfqs/${randomUUID()}`);
  await expect(page.getByRole('main').getByRole('alert')).toContainText('RFQ not found');
  await page.getByRole('link', { name: 'Return to auctions' }).click();
  await expect(page.getByRole('heading', { name: 'British Auctions', exact: true })).toBeVisible();
});

test('auction skeletons and the quote modal handle pending and failed requests', async ({ page, request }, info) => {
  const rfq = await create(request);
  for (const [path, message] of [['/', 'Loading auctions…'], [`/rfqs/${rfq.id}`, 'Loading auction…']]) {
    const endpoint = `**/api${path === '/' ? '/rfqs' : path}`;
    const load = Promise.withResolvers<void>();
    await page.route(endpoint, async route => {
      await load.promise;
      await route.continue();
    });
    await page.goto(path);
    const skeleton = page.getByRole('status').filter({ hasText: message });
    try {
      await expect(skeleton.locator('.skeleton').first()).toBeVisible();
    } finally {
      load.resolve();
    }
    await expect(skeleton).toHaveCount(0);
    await page.unroute(endpoint);
  }
  const trigger = page.getByRole('button', { name: 'Submit quote', exact: true });
  const modal = page.getByRole('dialog', { name: 'Submit supplier quote' });
  await expect(modal).toBeHidden();
  await trigger.click();
  await expect(modal.getByLabel('Carrier name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(modal).toBeHidden();
  await expect(trigger).toBeFocused();

  const send = Promise.withResolvers<void>();
  await page.route(`**/api/rfqs/${rfq.id}/bids`, async route => {
    await send.promise;
    await route.fulfill({ status: 503, json: { message: 'Could not submit the quote' } });
  });
  const pending = submit(page, 'Northstar Freight');
  try {
    await expect(modal.getByRole('button', { name: 'Submitting…' })).toBeDisabled();
  } finally {
    send.resolve();
  }
  expect((await pending).status()).toBe(503);
  await expect(modal.getByRole('alert')).toContainText('Could not submit the quote');
  await expect(modal.getByLabel('Carrier name')).toHaveValue('Northstar Freight');
  await modal.getByRole('button', { name: 'Cancel' }).click();
  await expect(trigger).toBeFocused();
});

test('readability, responsive layouts, keyboard focus, and screenshots', async ({ page, request }, info) => {
  const rfq = await create(request, { name: 'Nhava Sheva to Jebel Ali · FCL freight', referenceId: `FCL-${randomUUID().slice(0, 8)}` });
  await request.post(`/api/rfqs/${rfq.id}/bids`, { data: quote('Bluewater Logistics', '1820') });
  await request.post(`/api/rfqs/${rfq.id}/bids`, { data: quote('Harborline Freight', '1765.50') });
  await mkdir('.local/qa', { recursive: true });
  for (const [route, name] of [['/', 'listing'], ['/', 'creation'], [`/rfqs/${rfq.id}`, 'details']]) {
    await page.goto(route);
    await expect(page.locator('h1')).toBeVisible();
    if (name === 'listing') await expect(page.locator(`a.rfq-link[href="/rfqs/${rfq.id}"]`)).toBeVisible();
    if (name === 'creation') {
      await page.getByRole('button', { name: 'Create RFQ', exact: true }).click();
      await expect(page.getByRole('dialog', { name: 'Create RFQ' })).toBeVisible();
    }
    if (name === 'details') await expect(page.getByRole('table', { name: 'Supplier rankings', exact: true }).locator('tbody tr')).toHaveCount(2);
    await page.evaluate(() => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${name}: no page-level horizontal overflow`).toBe(true);
    const smallText = await page.locator('input, select, th, td, .badge, .field>label').evaluateAll(elements => elements.filter(el => parseFloat(getComputedStyle(el).fontSize) < 14).map(el => el.textContent));
    expect(smallText, `${name}: readable task-critical text`).toEqual([]);
    const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(accessibility.violations.map(v => ({ id: v.id, description: v.description, nodes: v.nodes.map(n => n.target) })), `${name}: accessibility audit`).toEqual([]);
    await page.screenshot({ path: `.local/qa/${info.project.name}-${name}.png`, fullPage: true });
  }
  await page.goto('/rfqs/new');
  await expect(page).toHaveURL('/');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
});

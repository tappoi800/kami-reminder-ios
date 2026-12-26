import { expect, test, type Page } from '@playwright/test';

const reminder = {
  id: 'r1', content: '歯医者\n定期検診', scheduledAt: '2030-07-13T01:00:00.000Z',
  createdAt: '2030-07-01T00:00:00.000Z', updatedAt: '2030-07-01T00:00:00.000Z',
};

async function mockApi(page: Page) {
  const reminders = [reminder];
  await page.route('**/api/**', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/api/reminders' && request.method() === 'GET') {
      await route.fulfill({ json: { reminders } });
    } else if (path === '/api/reminders' && request.method() === 'POST') {
      const body = request.postDataJSON();
      const added = { ...reminder, id: 'r2', content: body.content, remainingNotificationCount: 1, notifications: [] };
      reminders.unshift(added);
      await route.fulfill({ status: 201, json: { reminder: added } });
    } else if (path === '/api/reminders/r1' && request.method() === 'GET') {
      await route.fulfill({ json: { reminder: { ...reminder, remainingNotificationCount: 1, notifications: [{ id: 'n1', reminderId: 'r1', kind: 'minutes_30', status: 'pending', scheduledAt: '2030-07-13T00:30:00.000Z', attemptCount: 0, nextAttemptAt: '2030-07-13T00:30:00.000Z', sentAt: null, lastError: null, createdAt: reminder.createdAt, updatedAt: reminder.updatedAt }] } } });
    } else if (path === '/api/reminders/r1/complete' && request.method() === 'POST') {
      await route.fulfill({ json: { found: true, stoppedCount: 1 } });
    } else if (path === '/api/diagnostics') {
      await route.fulfill({ json: { diagnostics: { activeSubscriptionCount: 0, inactiveSubscriptionCount: 0, lastSuccessAt: null, lastError: null, vapidPublicKey: null } } });
    } else {
      await route.fulfill({ status: 404, json: { error: 'not found' } });
    }
  });
}

test.beforeEach(async ({ page }) => {
  await mockApi(page);
});

test('home opens the add modal and immediately reflects a saved reminder', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '予定一覧' })).toBeVisible();
  await expect(page.getByRole('button', { name: /歯医者/ })).toBeVisible();
  await expect(page.getByText('48時間以内の予定', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: '予定一覧' })).toHaveCount(0);
  await page.getByRole('button', { name: '予定を追加' }).click();
  const dialog = page.getByRole('dialog', { name: '予定を追加' });
  await expect(dialog.getByLabel(/予定日時/)).toHaveAttribute('placeholder', '');
  await dialog.getByLabel(/予定内容/).fill('旅行準備\n荷物を確認');
  await dialog.getByLabel(/予定日時/).fill('2030年7月20日10:00');
  await dialog.getByRole('button', { name: '予定を追加' }).click();
  await expect(page.getByText('予定を追加しました')).toBeVisible();
  await expect(page.getByRole('button', { name: /旅行準備/ })).toBeVisible();
});

test('legacy list URL redirects home without adding history, then details and completion remain available', async ({ page }) => {
  await page.goto('/reminders');
  await expect(page).toHaveURL('/');
  await page.getByRole('button', { name: /歯医者/ }).click();
  await expect(page.getByRole('heading', { name: /歯医者\s+定期検診/ })).toBeVisible();
  await expect(page.getByText('30分前')).toBeVisible();
  await page.getByRole('button', { name: '完了して残りの通知をすべて停止' }).click();
  await expect(page.getByText('この予定を完了し、残りの通知をすべて停止しますか？')).toBeVisible();
  await page.getByRole('button', { name: '完了する' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByText('完了しました。1件の通知を停止しました')).toBeVisible();
});

test('diagnostics explains PWA and notification setup', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '通知設定・診断' }).click();
  await expect(page.getByRole('heading', { name: '通知設定・診断' })).toBeVisible();
  await expect(page.getByText('iPhoneで通知を有効にする手順')).toBeVisible();
  await expect(page.getByRole('button', { name: 'テスト通知を送信' })).toBeDisabled();
});

test('production service worker carries a generated client build version', async ({ page }) => {
  const response = await page.request.get('/sw.js');
  expect(response.ok()).toBe(true);
  const source = await response.text();
  expect(source).toMatch(/kami-reminder-shell-[0-9a-f]{16}/);
  expect(source).not.toContain('__CLIENT_BUILD_VERSION__');
  expect(source).toContain('payload.data?.notificationScheduleId');
  expect(source).toContain('renotify: true');
  expect(source).not.toContain('`reminder-${payload.data.reminderId}`');
});

for (const width of [320, 375, 390, 430]) {
  test(`add modal fits a ${width}px viewport without horizontal overflow`, async ({ page }) => {
    await page.setViewportSize({ width, height: 568 });
    await page.goto('/');
    await page.getByRole('button', { name: '予定を追加' }).click();
    const dialog = page.getByRole('dialog', { name: '予定を追加' });
    await expect(dialog).toBeVisible();
    const layout = await page.evaluate(() => {
      const modal = document.querySelector<HTMLElement>('.modal')!;
      const dateInput = modal.querySelector<HTMLInputElement>('input')!;
      const modalStyle = getComputedStyle(modal);
      return {
        documentWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
        modalLeft: modal.getBoundingClientRect().left,
        modalRight: modal.getBoundingClientRect().right,
        inputRight: dateInput.getBoundingClientRect().right,
        overflowY: modalStyle.overflowY,
        maxHeight: modal.getBoundingClientRect().height,
        viewportHeight: window.innerHeight,
      };
    });
    expect(layout.documentWidth).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.modalLeft).toBeGreaterThanOrEqual(0);
    expect(layout.modalRight).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.inputRight).toBeLessThanOrEqual(layout.viewportWidth);
    expect(layout.overflowY).toBe('auto');
    expect(layout.maxHeight).toBeLessThanOrEqual(layout.viewportHeight);
  });
}

test('header remains opaque and sticky without covering initial content', async ({ page }) => {
  await page.goto('/');
  await page.addStyleTag({ content: 'main { min-height: 1800px; }' });
  const initial = await page.evaluate(() => {
    const header = document.querySelector<HTMLElement>('.app-header')!;
    const main = document.querySelector<HTMLElement>('main')!;
    return {
      headerBottom: header.getBoundingClientRect().bottom,
      mainTop: main.getBoundingClientRect().top,
      position: getComputedStyle(header).position,
      background: getComputedStyle(header).backgroundColor,
    };
  });
  expect(initial.position).toBe('sticky');
  expect(initial.mainTop).toBeGreaterThanOrEqual(initial.headerBottom);
  expect(initial.background).not.toMatch(/rgba\([^)]*,\s*0(?:\.0+)?\)/);
  await page.evaluate(() => window.scrollTo(0, 900));
  await expect.poll(() => page.locator('.app-header').evaluate((element) => element.getBoundingClientRect().top)).toBe(0);
});

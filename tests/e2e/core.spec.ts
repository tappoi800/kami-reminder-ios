import { expect, test, type Page } from '@playwright/test';

async function add(page: Page, content: string, when: string) {
  await page.getByRole('button', { name: '予定を追加' }).click();
  const dialog = page.getByRole('dialog', { name: '予定を追加' });
  await dialog.getByLabel(/予定内容/).fill(content);
  await dialog.getByLabel(/予定日時/).fill(when);
  await dialog.getByRole('button', { name: '予定を追加' }).click();
  await expect(page.getByText('予定を追加しました')).toBeVisible();
}

test('adds, keeps, edits and completes a reminder', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('これからの予定はありません')).toBeVisible();
  await add(page, '旅行準備\n荷物を確認', '2099年7月20日10:00');
  await page.reload();
  await page.getByRole('button', { name: /旅行準備/ }).click();
  await expect(page.getByText('30分前')).toBeVisible();
  await page.getByRole('button', { name: '編集' }).click();
  await page.getByLabel(/予定内容/).fill('出張準備');
  await page.getByRole('button', { name: '変更を保存' }).click();
  await expect(page.getByRole('heading', { name: '出張準備' })).toBeVisible();
  await page.getByRole('button', { name: '完了して残りの通知をすべて停止' }).click();
  await page.getByRole('button', { name: '完了する' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByText('完了しました。12件の通知を停止しました')).toBeVisible();
  await page.getByRole('button', { name: '履歴', exact: true }).click();
  await expect(page.getByText('完了済み')).toBeVisible();
});

test('notification page explains that notifications are off', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '通知設定・診断' }).click();
  await expect(page.getByRole('heading', { name: '通知設定・診断' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'テスト通知を送信' })).toBeDisabled();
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

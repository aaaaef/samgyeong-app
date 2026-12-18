// 사람이 누르는 간격. 앱은 짧은 사이에 같은 자리로 들어온 다른 버튼을 무시하므로,
// 일부러 빠르게 누르는 검사가 아니면 앞의 누름과 500ms 넘게 띄운다.
import type { Locator, Page } from '@playwright/test';

const APART = 600;
const last = new WeakMap<Page, number>();

/** 앞의 누름에서 충분히 지날 때까지 기다린다 */
export async function rested(page: Page): Promise<void> {
  const left = (last.get(page) ?? 0) + APART - Date.now();
  if (left > 0) await new Promise((r) => setTimeout(r, left));
}

/** 방금 눌렀다고 적는다. 빠르게 누르는 검사가 끝난 자리에서 쓴다 */
export function tapped(page: Page): void {
  last.set(page, Date.now());
}

/** 보통 사람처럼 한 번 누른다 */
export async function tap(target: Locator, options?: Parameters<Locator['click']>[0]): Promise<void> {
  const page = target.page();
  await rested(page);
  try {
    await target.click(options);
  } finally {
    tapped(page);
  }
}

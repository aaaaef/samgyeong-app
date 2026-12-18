import { findShop, isHubId, type Shop } from './places';
import type { HubId } from './types';

/** S2 주소. 가게에서 오면 shop을 붙이고, 도보는 주소에 쓰지 않고 가게 고정값을 쓴다 */
export const makeHref = (hub: HubId, shopId?: string | null): string =>
  `/make?hub=${hub}${shopId ? `&shop=${shopId}` : ''}`;

/** S2가 주소를 읽는 법. 모르는 가게이거나 번화가가 다르면 shop은 null이다 */
export function readMakeParams(params: { get(name: string): string | null }): {
  hub: HubId | null;
  shop: Shop | null;
} {
  const hub = params.get('hub');
  if (!isHubId(hub)) return { hub: null, shop: null };
  const shop = findShop(params.get('shop'));
  return { hub, shop: shop?.hub === hub ? shop : null };
}

export const passHref = (token: string): string => `/p/${token}`;
export const shopHref = (shopId: string): string => `/s/${shopId}`;
/** 화면 안의 체험 단추용. QR 집계에 들어가지 않는다 */
export const shopPreviewHref = (shopId: string): string => `/s/${shopId}?demo=1&entry=preview`;
export const isPreviewEntry = (params: { get(name: string): string | null }): boolean =>
  params.get('entry') === 'preview';

/** 대문. 시연할 때 여는 주소다 (명세 '대문') */
export const START_HREF = '/start';
export const SEOUL_REPORT_HREF = '/report/seoul';
export const KONKUK_REPORT_HREF = '/report/konkuk';
export const ABOUT_HREF = '/about';

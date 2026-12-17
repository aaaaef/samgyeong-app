import { findShop } from '@/contract/places';
import { query } from './db';
import { ApiFailure, isUuid } from './http';

/** A4. 같은 scanId는 한 번만 센다 */
export async function saveScan(body: Record<string, unknown>): Promise<void> {
  const { scanId, shopId, isDemo } = body;
  const shop = findShop(shopId);
  if (!isUuid(scanId) || shop === null || typeof isDemo !== 'boolean') {
    throw new ApiFailure('invalid_input');
  }
  await query(
    `insert into qr_events (scan_id, shop_id, is_demo) values ($1, $2, $3)
     on conflict (scan_id) do nothing`,
    [scanId, shop.id, isDemo],
  );
}

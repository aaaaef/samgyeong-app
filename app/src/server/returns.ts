import type { ReturnRequest } from '@/contract/api';
import { isHubId, REGION_NAMES } from '@/contract/places';
import type { RegionId } from '@/contract/types';
import { query } from './db';
import { ApiFailure, isIntIn, isUuid } from './http';
import { ROLLUP_SQL } from './rollupSql';
import { acceptsServiceDate, isServiceDate } from './time';

const FIELDS: readonly string[] = [
  'idempotencyKey',
  'serviceDate',
  'hub',
  'region',
  'leaveMin',
] satisfies (keyof ReturnRequest)[];
const LEAVE_FROM = 1020;
const LEAVE_TO = 1680;

const isRegionId = (v: unknown): v is RegionId =>
  typeof v === 'string' && Object.hasOwn(REGION_NAMES, v);

/** 다섯 항목 말고 무엇이든 들어오면 거절한다. 통행첩 주소나 가게 id를 받지 않기 위해서다 (AC-16) */
function parseRequest(body: Record<string, unknown>): ReturnRequest {
  const { idempotencyKey, serviceDate, hub, region, leaveMin } = body;
  if (
    Object.keys(body).some((key) => !FIELDS.includes(key)) ||
    !isUuid(idempotencyKey) ||
    !isServiceDate(serviceDate) ||
    !isHubId(hub) ||
    !isRegionId(region) ||
    !isIntIn(leaveMin, LEAVE_FROM, LEAVE_TO)
  ) {
    throw new ApiFailure('invalid_input');
  }
  return { idempotencyKey, serviceDate, hub, region, leaveMin };
}

/** A3. 원본 저장과 집계 증가가 한 문장이라 함께 커밋되거나 함께 취소된다 */
export async function saveReturn(body: Record<string, unknown>): Promise<void> {
  const req = parseRequest(body);
  if (!acceptsServiceDate(req.serviceDate, new Date())) {
    // 이미 저장된 요청의 재전송이면 기간이 지났어도 성공이다
    const saved = await query('select 1 from return_records where idempotency_key = $1', [
      req.idempotencyKey,
    ]);
    if (saved.length === 0) throw new ApiFailure('invalid_input');
    return;
  }
  const slot = Math.floor(req.leaveMin / 10) * 10;
  await query(ROLLUP_SQL, [req.idempotencyKey, req.serviceDate, req.hub, req.region, slot]);
}

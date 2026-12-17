import { randomBytes } from 'node:crypto';
import type { CreatePassRequest, PassLookup } from '@/contract/api';
import {
  BUFFER_MIN,
  findShop,
  isHubId,
  isStationId,
  MAX_MEMBERS,
  WALK_MAX,
  WALK_MIN,
} from '@/contract/places';
import { DEMO_SERVICE_DATE } from '@/contract/serviceDay';
import type { ApiErrorCode, HubId, Pass } from '@/contract/types';
import { rankHubs } from '@/core';
import { logFailure, query } from './db';
import { ApiFailure, isIntIn, isUuid } from './http';
import { acceptsServiceDate, isServiceDate, kstIso, serviceDayClose } from './time';
import { TIMETABLE } from './timetable';

const DEMO_LIFETIME_MS = 24 * 3_600_000;
const TOKEN = /^[A-Za-z0-9_-]{22}$/;

interface PassRow {
  token: string;
  hub: HubId;
  shop_id: string | null;
  service_date: string;
  walk_min: number;
  buffer_min: number;
  members: Pass['members'];
  group_leave_min: number;
  is_demo: boolean;
  expires_at: Date;
}
// date는 pg가 서버 시간대의 Date로 바꾸므로 글자로 받는다
const COLUMNS = `token, hub, shop_id, to_char(service_date, 'YYYY-MM-DD') as service_date,
  walk_min, buffer_min, members, group_leave_min, is_demo, expires_at`;

const toPass = (row: PassRow): Pass => ({
  token: row.token,
  hub: row.hub,
  shopId: row.shop_id,
  serviceDate: row.service_date,
  walkMin: row.walk_min,
  bufferMin: row.buffer_min,
  members: row.members.map(({ station, lastMin, leaveMin }) => ({ station, lastMin, leaveMin })),
  groupLeaveMin: row.group_leave_min,
  isDemo: row.is_demo,
  expiresAt: kstIso(row.expires_at),
});

/** A2와 S3가 함께 쓴다. 만료는 늘 서버의 실제 시각으로 본다 */
export async function findPass(token: string): Promise<PassLookup> {
  if (!TOKEN.test(token)) return { status: 'not_found' };
  try {
    const [row] = await query<PassRow>(`select ${COLUMNS} from passes where token = $1`, [token]);
    if (!row) return { status: 'not_found' };
    if (row.expires_at.getTime() <= Date.now()) return { status: 'expired' };
    return { status: 'ok', pass: toPass(row) };
  } catch (error) {
    logFailure('통행첩 조회', error);
    return { status: 'unavailable' };
  }
}

/** 시각과 상관없이 늘 틀린 요청을 거른다. 모르는 항목은 쓰지 않고 버린다 */
function parseRequest(body: Record<string, unknown>): CreatePassRequest {
  const { idempotencyKey, hub, shopId, serviceDate, walkMin, members, isDemo } = body;
  if (
    !isUuid(idempotencyKey) ||
    !isHubId(hub) ||
    !isServiceDate(serviceDate) ||
    !isIntIn(walkMin, WALK_MIN, WALK_MAX) ||
    !Array.isArray(members) ||
    !isIntIn(members.length, 1, MAX_MEMBERS) ||
    !members.every(isStationId) ||
    typeof isDemo !== 'boolean' ||
    (isDemo && serviceDate !== DEMO_SERVICE_DATE)
  ) {
    throw new ApiFailure('invalid_input');
  }
  const shop = shopId === null ? null : findShop(shopId);
  if (shopId !== null && (shop === null || shop.hub !== hub || shop.walkMin !== walkMin)) {
    throw new ApiFailure('invalid_input');
  }
  return { idempotencyKey, hub, shopId: shop?.id ?? null, serviceDate, walkMin, members, isDemo };
}

type Plan =
  | { reject: ApiErrorCode }
  | { reject: null; members: Pass['members']; groupLeaveMin: number; expiresAt: Date };

/** 지금 새로 만든다면 저장할 값. 시각은 모두 core로 다시 계산한다 */
function planPass(req: CreatePassRequest, now: Date): Plan {
  if (!req.isDemo && !acceptsServiceDate(req.serviceDate, now)) return { reject: 'invalid_input' };
  const result = rankHubs(
    { members: req.members, walkMin: req.walkMin, bufferMin: BUFFER_MIN },
    TIMETABLE,
  ).find((r) => r.hub === req.hub);
  if (!result) throw new Error('core 결과에 번화가가 없다');

  const members: Pass['members'] = [];
  for (const { station, lastMin, leaveMin } of result.members) {
    if (lastMin === null || leaveMin === null) return { reject: 'unknown_route' };
    members.push({ station, lastMin, leaveMin });
  }
  if (result.groupLeaveMin === null) return { reject: 'unknown_route' };
  return {
    reject: null,
    members,
    groupLeaveMin: result.groupLeaveMin,
    expiresAt: req.isDemo
      ? new Date(now.getTime() + DEMO_LIFETIME_MS)
      : serviceDayClose(req.serviceDate),
  };
}

const sameContent = (pass: Pass, req: CreatePassRequest): boolean =>
  pass.hub === req.hub &&
  pass.shopId === req.shopId &&
  pass.serviceDate === req.serviceDate &&
  pass.walkMin === req.walkMin &&
  pass.isDemo === req.isDemo &&
  pass.members.length === req.members.length &&
  pass.members.every((m, i) => m.station === req.members[i]);

/** A1. 같은 키가 이미 있으면 처음 만든 통행첩을 그대로 준다. 만료도 처음 값이다 */
export async function createPass(
  body: Record<string, unknown>,
): Promise<{ created: boolean; pass: Pass }> {
  const req = parseRequest(body);
  const now = new Date();
  const plan = planPass(req, now);

  if (plan.reject === null) {
    const [row] = await query<PassRow>(
      `insert into passes (token, idempotency_key, hub, shop_id, service_date, walk_min, buffer_min,
         members, group_leave_min, is_demo, expires_at, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       on conflict (idempotency_key) do nothing
       returning ${COLUMNS}`,
      [
        randomBytes(16).toString('base64url'),
        req.idempotencyKey,
        req.hub,
        req.shopId,
        req.serviceDate,
        req.walkMin,
        BUFFER_MIN,
        JSON.stringify(plan.members),
        plan.groupLeaveMin,
        req.isDemo,
        plan.expiresAt,
        now,
      ],
    );
    if (row) return { created: true, pass: toPass(row) };
  }

  // 이미 저장된 요청의 재전송이면 그사이 기간이 지났거나 막차표가 바뀌었어도 처음 결과를 준다
  const [saved] = await query<PassRow>(
    `select ${COLUMNS} from passes where idempotency_key = $1`,
    [req.idempotencyKey],
  );
  if (saved) {
    const pass = toPass(saved);
    if (!sameContent(pass, req)) throw new ApiFailure('key_reused');
    return { created: false, pass };
  }
  if (plan.reject !== null) throw new ApiFailure(plan.reject);
  throw new Error('키가 겹쳤지만 저장된 통행첩이 없다');
}

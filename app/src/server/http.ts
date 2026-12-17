import type { ApiError, ApiErrorCode } from '@/contract/types';
import { logFailure } from './db';

export const MAX_BODY_BYTES = 4096;

const STATUS: Record<ApiErrorCode, number> = {
  invalid_input: 400,
  unknown_route: 422,
  not_found: 404,
  expired: 410,
  key_reused: 409,
  unavailable: 503,
};
const MESSAGE: Record<ApiErrorCode, string> = {
  invalid_input: '요청 내용을 확인해 주세요',
  unknown_route: '막차를 확인하지 못한 귀가역이 있어요',
  not_found: '찾을 수 없어요',
  expired: '기간이 지난 통행첩이에요',
  key_reused: '같은 키로 다른 내용을 보냈어요',
  unavailable: '지금은 처리할 수 없어요. 잠시 뒤 다시 시도해 주세요',
};

/** 던지면 handle이 ApiError 응답으로 바꾼다 */
export class ApiFailure extends Error {
  constructor(readonly code: ApiErrorCode) {
    super(code);
  }
}

export function errorResponse(code: ApiErrorCode): Response {
  const body: ApiError = { error: { code, message: MESSAGE[code] } };
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
  if (code === 'unavailable') headers['Retry-After'] = '5';
  return Response.json(body, { status: STATUS[code], headers });
}

/** 예상하지 못한 오류도 ApiError 모양으로 답한다. 다시 보내면 되는 오류로 본다 */
export async function handle(where: string, run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof ApiFailure) return errorResponse(error.code);
    logFailure(where, error);
    return errorResponse('unavailable');
  }
}

/** 본문을 4KB까지만 읽는다. 넘거나 JSON 객체가 아니면 invalid_input */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader();
  if (!reader) throw new ApiFailure('invalid_input');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      // 남은 본문은 받지 않는다. 취소가 실패해도 답은 같다
      void reader.cancel().catch(() => {});
      throw new ApiFailure('invalid_input');
    }
    chunks.push(value);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new ApiFailure('invalid_input');
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ApiFailure('invalid_input');
  }
  return body as Record<string, unknown>;
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

export const isIntIn = (v: unknown, min: number, max: number): v is number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;

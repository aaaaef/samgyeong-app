import { randomUUID } from 'node:crypto';
import type { CreatePassRequest, QrRequest, ReturnRequest } from '@/contract/api';
import { POST as postPass } from '@/app/api/passes/route';
import { GET as getPassRoute } from '@/app/api/passes/[token]/route';
import { POST as postQr } from '@/app/api/qr/route';
import { GET as getReportRoute } from '@/app/api/report/[area]/route';
import { POST as postReturn } from '@/app/api/returns/route';

const post = (handler: (r: Request) => Promise<Response>) => (body: unknown) =>
  handler(
    new Request('http://localhost/api', {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

export const a1 = post(postPass);
export const a2 = (token: string) =>
  getPassRoute(new Request('http://localhost/api'), { params: Promise.resolve({ token }) });
export const a3 = post(postReturn);
export const a4 = post(postQr);
export const a5 = (area: string) =>
  getReportRoute(new Request('http://localhost/api'), { params: Promise.resolve({ area }) });

/** 명세 A1의 예시 */
export const passBody = (over: Partial<CreatePassRequest> = {}): CreatePassRequest => ({
  idempotencyKey: randomUUID(),
  hub: 'konkuk',
  shopId: 'konkuk-a',
  serviceDate: '2026-12-18',
  walkMin: 6,
  members: ['daehwa', 'bupyeong', 'seohyeon'],
  isDemo: true,
  ...over,
});
/** 명세 A3의 예시 */
export const returnBody = (over: Partial<ReturnRequest> = {}): ReturnRequest => ({
  idempotencyKey: randomUUID(),
  serviceDate: '2026-12-18',
  hub: 'konkuk',
  region: 'seongnam',
  leaveMin: 1390,
  ...over,
});
export const qrBody = (over: Partial<QrRequest> = {}): QrRequest => ({
  scanId: randomUUID(),
  shopId: 'konkuk-a',
  isDemo: true,
  ...over,
});

export const errorCode = async (res: Response): Promise<string> =>
  ((await res.json()) as { error: { code: string } }).error.code;

import type { PassResponse } from '@/contract/api';
import { errorResponse, handle } from '@/server/http';
import { findPass } from '@/server/passes';

export const dynamic = 'force-dynamic';

const MAX_SHARED_AGE_S = 3600;

/** A2 통행첩 보기 */
export function GET(
  _request: Request,
  { params }: { params: Promise<{ token: string }> },
): Promise<Response> {
  return handle('A2 passes', async () => {
    const found = await findPass((await params).token);
    if (found.status !== 'ok') return errorResponse(found.status);
    // 중간 캐시가 만료된 통행첩을 내주지 않게 남은 시간보다 길게 두지 않는다
    const left = Math.floor((Date.parse(found.pass.expiresAt) - Date.now()) / 1000);
    const age = Math.max(0, Math.min(left, MAX_SHARED_AGE_S));
    return Response.json({ pass: found.pass } satisfies PassResponse, {
      headers: { 'Cache-Control': `public, max-age=0, s-maxage=${age}` },
    });
  });
}

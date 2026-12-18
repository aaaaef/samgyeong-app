import { after } from 'next/server';
import { claimBellPushes, isCronCall, pushConfig } from '@/server/bellPush';
import { errorResponse, handle } from '@/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
/** 가져온 종은 응답 뒤에 각 시각까지(길어야 60초) 기다렸다 보낸다 */
export const maxDuration = 90;

const NO_STORE = { 'Cache-Control': 'no-store' };

/** A6 곧 울릴 종 보내기. 밖의 예약 서비스가 매분 부른다 */
export function GET(request: Request): Promise<Response> {
  return handle('A6 bell-push tick', async () => {
    const config = pushConfig();
    if (!config) return errorResponse('not_found');
    if (!isCronCall(request, config)) return new Response(null, { status: 401, headers: NO_STORE });
    const { claimed, later } = await claimBellPushes(config);
    if (later) after(later);
    return Response.json({ claimed }, { headers: NO_STORE });
  });
}

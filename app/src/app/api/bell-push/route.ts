import { after } from 'next/server';
import { pushConfig, removeBellPush, saveBellPush } from '@/server/bellPush';
import { errorResponse, handle, readBody } from '@/server/http';

export const runtime = 'nodejs';
// 환경 변수를 요청마다 읽는다. 빌드할 때 굳히지 않는다
export const dynamic = 'force-dynamic';
/** 70초 안의 종은 응답 뒤에 그 시각까지 기다렸다 보낸다 */
export const maxDuration = 90;

const NO_STORE = { 'Cache-Control': 'no-store' };

/** A6 공개 키 */
export function GET(): Promise<Response> {
  return handle('A6 bell-push', async () => {
    const config = pushConfig();
    if (!config) return errorResponse('not_found');
    return Response.json({ publicKey: config.publicKey }, { headers: NO_STORE });
  });
}

/** A6 알림 종 저장 */
export function PUT(request: Request): Promise<Response> {
  return handle('A6 bell-push', async () => {
    const config = pushConfig();
    if (!config) return errorResponse('not_found');
    const later = await saveBellPush(await readBody(request), config);
    if (later) after(later);
    return new Response(null, { status: 204, headers: NO_STORE });
  });
}

/** A6 알림 종 지우기 */
export function DELETE(request: Request): Promise<Response> {
  return handle('A6 bell-push', async () => {
    if (!pushConfig()) return errorResponse('not_found');
    await removeBellPush(await readBody(request));
    return new Response(null, { status: 204, headers: NO_STORE });
  });
}

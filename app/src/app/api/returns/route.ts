import { handle, readBody } from '@/server/http';
import { saveReturn } from '@/server/returns';

/** A3 귀가 기록 */
export function POST(request: Request): Promise<Response> {
  return handle('A3 returns', async () => {
    await saveReturn(await readBody(request));
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  });
}

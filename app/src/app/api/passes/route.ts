import type { PassResponse } from '@/contract/api';
import { handle, readBody } from '@/server/http';
import { createPass } from '@/server/passes';

/** A1 통행첩 만들기 */
export function POST(request: Request): Promise<Response> {
  return handle('A1 passes', async () => {
    const { created, pass } = await createPass(await readBody(request));
    return Response.json({ pass } satisfies PassResponse, {
      status: created ? 201 : 200,
      headers: { 'Cache-Control': 'no-store' },
    });
  });
}

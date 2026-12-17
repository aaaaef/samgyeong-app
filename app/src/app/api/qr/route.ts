import { handle, readBody } from '@/server/http';
import { saveScan } from '@/server/qr';

/** A4 가게 QR 진입 */
export function POST(request: Request): Promise<Response> {
  return handle('A4 qr', async () => {
    await saveScan(await readBody(request));
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
  });
}

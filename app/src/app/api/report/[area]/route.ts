import { errorResponse, handle } from '@/server/http';
import { isReportArea, loadReport } from '@/server/report';

export const dynamic = 'force-dynamic';

/** A5 앱에서 모은 기록 */
export function GET(
  _request: Request,
  { params }: { params: Promise<{ area: string }> },
): Promise<Response> {
  return handle('A5 report', async () => {
    const { area } = await params;
    if (!isReportArea(area)) return errorResponse('not_found');
    return Response.json(await loadReport(area), {
      headers: { 'Cache-Control': 'public, max-age=0, s-maxage=60' },
    });
  });
}

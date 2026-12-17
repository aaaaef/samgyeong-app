import type { HubId, Pass, RegionId, ServiceDate, ServiceMin, StationId } from './types';

/** A1 POST /api/passes */
export interface CreatePassRequest {
  idempotencyKey: string;
  hub: HubId;
  shopId: string | null;
  serviceDate: ServiceDate;
  walkMin: number;
  members: StationId[];
  isDemo: boolean;
}
/** A1의 201·200과 A2의 200 */
export interface PassResponse {
  pass: Pass;
}

/** A3 POST /api/returns. 통행첩 주소나 가게 id를 넣으면 400이다 */
export interface ReturnRequest {
  idempotencyKey: string;
  serviceDate: ServiceDate;
  hub: HubId;
  region: RegionId;
  leaveMin: ServiceMin;
}

/** A4 POST /api/qr */
export interface QrRequest {
  scanId: string;
  shopId: string;
  isDemo: boolean;
}

/** A5 GET /api/report/[area] */
export type ReportArea = 'seoul' | 'konkuk';
export interface ReportResponse {
  area: ReportArea;
  updatedAt: string;
  returns: { hub: HubId; region: RegionId; n: number | null; few: boolean }[];
  qrScans: { real: number; demo: number } | null;
}

/** 서버의 통행첩 조회 결과. A2와 S3가 같은 함수를 쓴다 */
export type PassLookup =
  | { status: 'ok'; pass: Pass }
  | { status: 'not_found' | 'expired' | 'unavailable' };

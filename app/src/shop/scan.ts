import type { QrRequest } from '@/contract/api';
import { isDemoMode } from '@/contract/clock';
import { KEYS, readStore, writeStore } from '@/contract/storage';

/** 이 탭에서 쓴 가게별 scanId. 망가진 값은 없는 것으로 본다 */
export function parseScans(raw: string | null): Record<string, string> {
  try {
    const saved: unknown = JSON.parse(raw ?? '{}');
    if (typeof saved !== 'object' || saved === null || Array.isArray(saved)) return {};
    return Object.fromEntries(
      Object.entries(saved).filter((e): e is [string, string] => typeof e[1] === 'string'),
    );
  } catch {
    return {};
  }
}

/** crypto.randomUUID는 HTTPS와 localhost에만 있다. 사설 주소로 시험할 때도 화면이 멈추지 않게 한다 */
export function newScanId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const hex = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return [0, 8, 12, 16, 20].map((at, i, all) => hex.slice(at, all[i + 1])).join('-');
}

function scanIdFor(shopId: string): string {
  const scans = parseScans(readStore('session', KEYS.scans));
  const known = scans[shopId];
  if (known) return known;
  const scanId = newScanId();
  writeStore('session', KEYS.scans, JSON.stringify({ ...scans, [shopId]: scanId }));
  return scanId;
}

/** 이 문서에서 이미 보낸 가게. 화면을 오갔다 돌아와도 다시 보내지 않는다 */
const sent = new Set<string>();

/**
 * 가게 QR 진입을 한 번 알린다 (A4). 새로고침하면 같은 scanId라서 서버는 한 번만 센다.
 * 실패해도 화면은 그대로이고 다시 보내지 않는다.
 */
export function reportScan(shopId: string): void {
  if (sent.has(shopId)) return;
  sent.add(shopId);
  const body: QrRequest = { scanId: scanIdFor(shopId), shopId, isDemo: isDemoMode() };
  fetch('/api/qr', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => {});
}

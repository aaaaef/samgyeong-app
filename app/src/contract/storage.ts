/** 기기 저장소 키. 새 키는 여기에만 더한다 */
export const KEYS = {
  party: 'samgyeong.party.v1', // localStorage
  demoParty: 'samgyeong.demo.party.v1', // sessionStorage
  demoMode: 'samgyeong.demo.mode.v1', // sessionStorage
  demoOffset: 'samgyeong.demo.offset.v1', // sessionStorage
  outbox: 'samgyeong.outbox.v1', // localStorage. 보낼 목록
  bell: 'samgyeong.bell.v1', // localStorage. 켜 둔 종 하나와 울린 기록
  scans: 'samgyeong.qr.scans.v1', // sessionStorage. 가게 id별 scanId
} as const;

const memory = new Map<string, string>();
const area = (kind: 'local' | 'session'): Storage =>
  kind === 'local' ? window.localStorage : window.sessionStorage;

/** 저장소를 못 쓰는 브라우저에서는 메모리로 동작한다 */
export function readStore(kind: 'local' | 'session', key: string): string | null {
  const held = memory.get(key);
  if (held !== undefined) return held;
  try {
    return area(kind).getItem(key);
  } catch {
    return null;
  }
}

export function writeStore(kind: 'local' | 'session', key: string, value: string): void {
  try {
    area(kind).setItem(key, value);
    memory.delete(key);
  } catch {
    memory.set(key, value);
  }
}

/** 다른 휴대폰에서 열 수 있는 주소만 돌려준다. 없거나 이 컴퓨터를 가리키면 null */
export function usableBaseUrl(raw: string | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    const local = ['localhost', '127.0.0.1', '[::1]', '0.0.0.0'];
    if (local.includes(url.hostname) || url.hostname.endsWith('.localhost')) return null;
    return url.origin;
  } catch {
    return null;
  }
}

/*
 * 저장(보낼 목록)과 통행첩 조회가 함께 쓰는 다시 시도하는 규칙 (명세 S3, 7번).
 * 실패하고 5초·15초·60초 뒤, 그 뒤로는 60초마다.
 */
const DELAYS_MS = [5_000, 15_000, 60_000] as const;

/** 처음부터 세어 step번째(0부터) 다시 시도하기까지 기다리는 시간 */
export const retryDelay = (step: number): number => DELAYS_MS[step] ?? 60_000;

/** 서버는 DB를 최대 6초 기다린다. 그보다 길게 붙잡히면 통신 오류로 본다 */
export const TIMEOUT_MS = 10_000;

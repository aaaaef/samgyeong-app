// S8에 적는 자료와 라이선스. report.test.ts가 막차표 조회일, package.json, node_modules와 대조한다.

/**
 * 막차를 확인한 이동의 비율(%). 분모는 여섯 번화가로 온 경기·인천 이동 전체라
 * 화면이 읽는 41행에는 없다. data/의 원본으로 계산한 값이다.
 */
export const MATCHED_PERCENT = 53;
/** OA-22172, 2025년 4분기 화양동. 커피·제과를 뺀 8개 업종의 점포 수 */
export const HWAYANG_SHOPS = 911;

export const TIMETABLE_QUERIES: readonly { date: string; cells: number }[] = [
  { date: '2026-12-04', cells: 30 },
  { date: '2026-12-06', cells: 12 },
  { date: '2026-12-17', cells: 48 },
];

export interface PackageLicense {
  name: string;
  license: string;
  role: string;
}
/** 서비스를 돌리는 데 쓰는 것 */
export const RUNTIME_PACKAGES: readonly PackageLicense[] = [
  { name: 'next', license: 'MIT', role: '웹 화면과 서버' },
  { name: 'react', license: 'MIT', role: '화면' },
  { name: 'react-dom', license: 'MIT', role: '화면' },
  { name: 'pg', license: 'MIT', role: 'PostgreSQL 연결' },
  { name: 'qrcode.react', license: 'ISC', role: 'QR 그리기' },
  { name: 'web-push', license: 'MPL-2.0', role: '알림 종 보내기' },
];
export const FONT_PACKAGE: PackageLicense = {
  name: '@fontsource/noto-serif-kr',
  license: 'OFL-1.1',
  role: '제목 글꼴',
};
/** 만들고 검사할 때만 쓰는 것 */
export const DEV_PACKAGES: readonly PackageLicense[] = [
  { name: 'typescript', license: 'Apache-2.0', role: '타입 검사' },
  { name: 'vitest', license: 'MIT', role: '계산 검사' },
  { name: '@playwright/test', license: 'Apache-2.0', role: '화면 검사' },
  { name: '@types/node', license: 'MIT', role: '타입 선언' },
  { name: '@types/pg', license: 'MIT', role: '타입 선언' },
  { name: '@types/react', license: 'MIT', role: '타입 선언' },
  { name: '@types/react-dom', license: 'MIT', role: '타입 선언' },
  { name: '@types/web-push', license: 'MIT', role: '타입 선언' },
];

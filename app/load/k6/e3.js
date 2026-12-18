// E3의 요청. API 다섯 종류를 정한 비율로 섞어 초당 일정하게 보낸다. 서버가 느려져도 요청 수를 줄이지 않는다.
// 서버가 여럿이면 차례로 번갈아 보낸다. 요청마다 기록하지 않고 종류별 합계만 남긴다.
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Rate, Trend } from 'k6/metrics';

const TARGETS = JSON.parse(__ENV.TARGETS || '[]');
if (TARGETS.length === 0 || !TARGETS.every((t) => /^http:\/\/127\.0\.0\.1:300[12]$/.test(t))) {
  throw new Error('대상 주소가 이 컴퓨터의 3001·3002 포트가 아니다. 아무것도 보내지 않고 멈춘다');
}
const tokens = new SharedArray('tokens', () => JSON.parse(open(__ENV.TOKENS)));
const RATE = Number(__ENV.RATE);
const RUN = __ENV.RUN; // 16진수 8자. 이번 실행이 만든 행을 알아보는 앞자리
const SERVICE_DATE = __ENV.SERVICE_DATE;
/** 100건 중 몇 건인지. 합이 100이어야 한다 */
const MIX = JSON.parse(__ENV.MIX);
const KINDS = ['view', 'create', 'qr', 'return', 'report'];
const CODES = ['0', '200', '201', '204', '400', '404', '409', '410', '422', '500', '503', 'other'];

// 0~99번 칸에 종류를 채운다. 보낼 때는 칸을 37칸씩 건너뛰며 돌아 종류가 고르게 섞인다
const SLOTS = [];
for (const kind of KINDS) for (let i = 0; i < MIX[kind]; i++) SLOTS.push(kind);
if (SLOTS.length !== 100) throw new Error('비율의 합이 100이 아니다');

const ms = new Trend('e3_ms', true);
const failed = new Rate('e3_failed');
const byKind = Object.fromEntries(KINDS.map((k) => [k, new Trend(`e3_ms_${k}`, true)]));
const codes = Object.fromEntries(KINDS.flatMap((k) => CODES.map((c) => [`${k}_${c}`, new Counter(`e3_code_${k}_${c}`)])));
const target = new Counter('e3_target');

export const options = {
  scenarios: {
    mix: {
      executor: 'constant-arrival-rate',
      rate: RATE,
      timeUnit: '1s',
      duration: `${__ENV.SECONDS}s`,
      preAllocatedVUs: Math.max(50, Math.ceil(RATE * 0.4)),
      maxVUs: Math.max(200, RATE * 2),
      gracefulStop: '12s',
    },
  },
  // 주소에 통행첩 주소가 들어 있어 url을 기록에서 뺀다
  systemTags: ['status', 'scenario'],
  summaryTrendStats: ['med', 'p(95)', 'p(99)', 'max'],
  thresholds: { 'e3_target{port:3001}': ['count>=0'], 'e3_target{port:3002}': ['count>=0'] },
};

const JSON_HEADERS = { 'Content-Type': 'application/json' };
const hex = (n, width) => n.toString(16).padStart(width, '0');
/** 종류마다 가운데 묶음이 달라 지울 때 서로 섞이지 않는다 */
const key = (kind, n) => `${RUN}-e3${kind}0-4000-8000-${hex(n, 12)}`;
const MEMBERS = [['daehwa', 'bupyeong', 'seohyeon'], ['daehwa', 'seohyeon'], ['bupyeong'], ['seohyeon', 'bupyeong']];
const HUBS = ['hongdae', 'jongno3ga', 'euljiro3ga', 'gangnam', 'seongsu', 'konkuk'];
const REGIONS = ['goyang', 'suwon', 'incheon_bupyeong', 'uijeongbu', 'seongnam', 'yongin', 'hwaseong', 'bucheon'];

// 요청 내용은 아무렇게나 고른다. 순번으로 고르면 서버마다 내용이 치우친다
const pick = (n) => Math.floor(Math.random() * n);
const send = {
  view: (base) => http.get(`${base}/api/passes/${tokens[Math.floor(Math.random() * tokens.length)]}`, { timeout: '10s' }),
  create: (base, n) =>
    http.post(
      `${base}/api/passes`,
      JSON.stringify({ idempotencyKey: key('c', n), hub: 'konkuk', shopId: null, serviceDate: '2026-12-18', walkMin: 5, members: MEMBERS[pick(4)], isDemo: true }),
      { timeout: '10s', headers: JSON_HEADERS },
    ),
  qr: (base, n) =>
    http.post(`${base}/api/qr`, JSON.stringify({ scanId: key('a', n), shopId: pick(3) === 0 ? 'konkuk-b' : 'konkuk-a', isDemo: true }), {
      timeout: '10s',
      headers: JSON_HEADERS,
    }),
  return: (base, n) =>
    http.post(
      `${base}/api/returns`,
      JSON.stringify({ idempotencyKey: key('b', n), serviceDate: SERVICE_DATE, hub: HUBS[pick(6)], region: REGIONS[pick(8)], leaveMin: 1320 + (pick(12)) * 10 }),
      { timeout: '10s', headers: JSON_HEADERS },
    ),
  report: (base, n) => http.get(`${base}/api/report/${pick(2) === 0 ? 'seoul' : 'konkuk'}`, { timeout: '10s' }),
};
const EXPECTED = { view: 200, create: 201, qr: 204, return: 204, report: 200 };

export default function () {
  const n = exec.scenario.iterationInTest;
  const kind = SLOTS[(n * 37) % 100];
  // 차례로 번갈아 보내되 100건마다 순서를 뒤집는다. 그러지 않으면 종류가 순번의 홀짝에 묶여 서버마다 비율이 달라진다
  const base = TARGETS[(n + Math.floor(n / 100)) % TARGETS.length];
  const res = send[kind](base, n);
  const code = CODES.includes(String(res.status)) ? String(res.status) : 'other';
  ms.add(res.timings.duration);
  byKind[kind].add(res.timings.duration);
  codes[`${kind}_${code}`].add(1);
  failed.add(res.status !== EXPECTED[kind]);
  target.add(1, { port: base.slice(-4) });
}

export function handleSummary(data) {
  return { [__ENV.SUMMARY]: JSON.stringify(data.metrics) };
}

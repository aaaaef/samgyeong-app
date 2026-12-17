// 실험 B의 요청. 네 종류를 초당 일정하게 보낸다. 서버가 느려져도 요청 수를 줄이지 않는다.
// 저장이 503이거나 답이 없으면 앱과 같은 간격(5초·15초·60초, 그 뒤로 60초마다)으로 같은 키를 다시 보낸다.
import { sleep } from 'k6';
import { SharedArray } from 'k6/data';
import exec from 'k6/execution';
import http from 'k6/http';
import { Trend } from 'k6/metrics';

const BASE = __ENV.BASE_URL || '';
if (!/^http:\/\/(127\.0\.0\.1|localhost):3001$/.test(BASE)) {
  throw new Error('대상 주소가 이 컴퓨터의 3001 포트가 아니다. 아무것도 보내지 않고 멈춘다');
}
const tokens = new SharedArray('tokens', () => JSON.parse(open(__ENV.TOKENS)));
const RATES = JSON.parse(__ENV.RATES);
const RUN = __ENV.RUN; // 16진수 8자. 이번 실행의 키를 알아보는 앞자리
const DURATION = `${__ENV.SECONDS}s`;
const WAITS_S = [5, 15, 60];

const done = new Trend('e6_request', true);

const scenario = (name, perSecond) => ({
  executor: 'constant-arrival-rate',
  exec: name,
  rate: perSecond,
  timeUnit: '1s',
  duration: DURATION,
  // 저장은 다시 보낼 때까지 기다리는 사람이 쌓인다
  preAllocatedVUs: name === 'save' ? perSecond * 25 : Math.max(10, perSecond),
  maxVUs: name === 'save' ? perSecond * 90 : perSecond * 12,
  gracefulStop: '95s',
});

export const options = {
  scenarios: Object.fromEntries(Object.entries(RATES).map(([name, rate]) => [name, scenario(name, rate)])),
  // 주소에 통행첩 주소가 들어 있어 url을 기록에서 뺀다
  systemTags: ['status', 'name', 'scenario'],
  summaryTrendStats: ['med', 'p(95)', 'max'],
};

const params = (name, extra = {}) => Object.assign({ timeout: '10s', tags: { name } }, extra);
const note = (kind, attempt, res, state) =>
  done.add(res.timings.duration, { kind, attempt: String(attempt), code: String(res.status), state });

export function save() {
  const n = exec.scenario.iterationInTest;
  const body = JSON.stringify({
    idempotencyKey: `${RUN}-e600-4000-8000-${n.toString(16).padStart(12, '0')}`,
    hub: 'konkuk',
    shopId: null,
    serviceDate: '2026-12-18',
    walkMin: 5,
    members: ['daehwa', 'bupyeong', 'seohyeon'],
    isDemo: true,
  });
  for (let attempt = 0; ; attempt++) {
    const res = http.post(`${BASE}/api/passes`, body, params('save', { headers: { 'Content-Type': 'application/json' } }));
    const ok = res.status === 201 || res.status === 200;
    note('save', attempt, res, ok ? 'ok' : 'fail');
    const again = res.status === 0 || res.status >= 500;
    if (ok || !again) return;
    sleep(WAITS_S[attempt] ?? 60);
  }
}

/** 이미 있는 통행첩. 서버는 DB가 멈춰도 200으로 답하므로 화면에 적힌 상태를 본다 */
export function pass() {
  const res = http.get(`${BASE}/p/${tokens[Math.floor(Math.random() * tokens.length)]}`, params('pass'));
  const found = /data-pass-state="(\w+)"/.exec(res.body || '');
  note('pass', 0, res, res.status === 200 && found && found[1] === 'ok' ? 'ok' : 'fail');
}

export function home() {
  const res = http.get(`${BASE}/`, params('home'));
  note('home', 0, res, res.status === 200 && (res.body || '').includes('어디서 만나야') ? 'ok' : 'fail');
}

export function timetable() {
  const res = http.get(`${BASE}/data/timetable.v1.json`, params('timetable'));
  note('timetable', 0, res, res.status === 200 && (res.body || '').includes('"konkuk"') ? 'ok' : 'fail');
}

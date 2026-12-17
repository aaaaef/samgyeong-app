// 잰 값을 표로 쓴다. 통행첩 주소, 멱등 키, 귀가 정보는 받지도 쓰지도 않는다.
import { KINDS } from './load-run.mjs';

export const KIND_NAMES = {
  save: '통행첩 저장',
  pass: '있는 통행첩 조회 /p/{token}',
  home: '첫 화면 /',
  timetable: '막차표 파일',
};
const s = (ms) => (ms === null || ms === undefined ? '–' : `${(ms / 1000).toFixed(1)}초`);
const ms = (v) => (v === null || v === undefined ? '–' : v < 10 ? v.toFixed(1) : v.toFixed(0));
/** DB가 답하는지 20ms 남짓마다 확인하므로 앱이 그보다 먼저 성공하면 음수가 나온다 */
const sinceReady = (v) => (v === null ? '–' : v <= 50 ? '50ms 이내' : `${v.toFixed(0)}ms`);
const pct = (v) => (v === null ? '–' : `${v.toFixed(0)}%`);
const row = (...cells) => `| ${cells.join(' | ')} |`;
const head = (...cells) => `${row(...cells)}\n|${cells.map(() => '---').join('|')}|`;

/** 예상과 대조한다. 하나라도 false면 그 되풀이는 예상과 다르다 */
export function judgeFlow(f) {
  const { create, returns, lost, friend } = f;
  return {
    '멈춘 동안 열려 있던 것·계산·공개 자료가 모두 됨': f.checks.every((c) => c.ok),
    '확인을 모두 DB가 꺼져 있는 동안 마침': f.checksInTime,
    '링크를 처음 여는 친구는 멈춘 동안 열지 못함': !friend.during.opened,
    '그 친구도 복구 뒤 누르지 않고 열림': friend.auto,
    '누르지 않아도 저장됨': create.auto,
    '같은 키로만 다시 보냄': create.keys === 1,
    '새 통행첩이 정확히 1개': create.rowsForKey === 1 && create.passesAdded === 1,
    '귀가 기록': f.demo
      ? returns.requests === 0 && returns.rowsAdded === 0 && returns.rollupAdded === 0
      : returns.keys === 1 && !returns.sameKeyAsPass && returns.rowsAdded === 1 && returns.rollupAdded === 1,
    '응답을 잃어도 통행첩 1개':
      lost.committedBeforeCut === 1 && lost.passKeys === 1 && lost.passTries === 2 && lost.passRows === 1,
    '응답을 잃어도 귀가 기록 1건': f.demo
      ? lost.returnTries === 0
      : lost.returnCommittedBeforeCut === 1 && lost.returnKeys === 1 && lost.returnTries === 2 &&
        lost.returnRows === 1 && lost.rollupAdded === 1,
    '화면 오류 없음': f.pageErrors.length === 0,
  };
}

export function judgeLoad(r) {
  const failed = (phase, kind) => r.table.find((t) => t.phase === phase && t.kind === kind);
  const none = (phase, kind) => failed(phase, kind).failed === 0;
  return {
    '전: 실패 0건': KINDS.every((k) => none('전', k)),
    '중: 첫 화면과 막차표 실패 0건': none('중', 'home') && none('중', 'timetable'),
    '중: 저장 실패는 모두 503': Object.keys(failed('중', 'save').codes).every((c) => ['200', '201', '503'].includes(c)),
    '후: 실패 0건': KINDS.every((k) => none('후', k)),
    '보낸 키 수 = DB 통행첩 수': r.saves.sentKeys === r.saves.dbRows && r.saves.sentKeys === r.saves.dbExpected,
    '키 중복 0': r.saves.duplicates === 0,
    '못 보낸 요청 0': r.dropped === 0,
  };
}

const verdicts = (results, judge) => {
  const judged = results.map((r) => judge(r));
  return [
    head('예상', ...results.map((_, i) => `${i + 1}회`)),
    ...Object.keys(judged[0]).map((name) => row(name, ...judged.map((j) => (j[name] ? '맞음' : '**다름**')))),
  ].join('\n');
};

export function flowTables(flows) {
  const out = [];
  for (const demo of [false, true]) {
    const list = flows.filter((f) => f.demo === demo);
    if (list.length === 0) continue;
    const times = list.map((_, i) => `${i + 1}회`);
    const line = (name, get) => row(name, ...list.map(get));
    out.push(`### ${demo ? '시연' : '일반'} 모드`, '', verdicts(list, judgeFlow), '');
    out.push(
      head('멈춘 동안 (걸린 시간)', ...times),
      ...list[0].checks.map((c, i) =>
        line(c.name, (f) => `${f.checks[i].ok ? '됨' : `**안 됨** ${f.checks[i].note}`} ${ms(f.checks[i].ms)}ms`),
      ),
      line('링크를 처음 여는 친구', (f) => `${f.friend.during.opened ? '됨' : '안 됨'} (HTTP ${f.friend.during.status}) ${ms(f.friend.during.ms)}ms`),
      '',
      head('잰 것', ...times),
      line('DB가 답하지 않은 시간', (f) => s(f.times.downMs)),
      line('켜는 명령부터 DB가 답하기까지', (f) => s(f.times.startToReadyMs)),
      line('저장 요청 (꺼진 때부터, 응답)', (f) => f.create.tries.map((t) => `${s(t.atMs)} ${t.status}`).join(', ')),
      line('복구부터 링크가 나오기까지', (f) => s(f.create.recoveryToSavedMs)),
      line('처음 연 친구의 조회 (꺼진 때부터, 응답)', (f) => f.friend.looks.map((t) => `${s(t.atMs)} ${t.status}`).join(', ')),
      line('복구부터 처음 연 친구의 화면이 열리기까지', (f) => s(f.friend.recoveryToOpenMs)),
      line('새 통행첩 수', (f) => f.create.passesAdded),
      line('귀가 기록 요청 / 원본 / 집계 증가', (f) => `${f.returns.requests} / ${f.returns.rowsAdded} / ${f.returns.rollupAdded}`),
      line('응답을 잃은 저장: 요청 / 통행첩', (f) => `${f.lost.passTries} / ${f.lost.passRows}`),
      line('다시 보낸 저장의 응답', (f) => f.lost.resendStatus),
      line('응답을 잃은 귀가 기록: 요청 / 원본 / 집계 증가', (f) => `${f.lost.returnTries} / ${f.lost.returnRows} / ${f.lost.rollupAdded}`),
      line('응답을 잃고 링크가 나오기까지', (f) => s(f.lost.savedMs)),
      line('세지 못하고 사라진 가게 QR 기록', (f) => f.lostScans),
      '',
    );
  }
  return out.join('\n');
}

export function loadTables(results) {
  const times = results.map((_, i) => `${i + 1}회`);
  const line = (name, get) => row(name, ...results.map(get));
  const out = [verdicts(results, judgeLoad), ''];
  out.push(head('구간', '종류', '회', '요청', '상태 코드', '실패', 'p50 ms', 'p95 ms', '최대 ms'));
  for (const phase of ['전', '중', '후']) {
    for (const kind of KINDS) {
      results.forEach((r, i) => {
        const t = r.table.find((x) => x.phase === phase && x.kind === kind);
        const codes = Object.entries(t.codes).map(([c, n]) => `${c}: ${n}`).join(', ') || '–';
        out.push(row(phase, KIND_NAMES[kind], i + 1, t.count, codes, t.failed, ms(t.p50), ms(t.p95), ms(t.max)));
      });
    }
  }
  out.push(
    '',
    head('저장과 복구', ...times),
    line('보낸 서로 다른 키', (r) => r.saves.sentKeys),
    line('DB의 통행첩', (r) => r.saves.dbRows),
    line('키 중복', (r) => r.saves.duplicates),
    line('첫 요청이 실패한 저장', (r) => r.saves.held),
    line('같은 키로 다시 보낸 요청', (r) => r.saves.resends),
    line('실패로 답했지만 이미 저장돼 있던 것 (재전송에 200)', (r) => r.saves.savedAlready),
    line('DB가 답하지 않은 시간', (r) => s(r.recovery.downMs)),
    line('켜는 명령부터 DB가 답하기까지', (r) => s(r.recovery.startToReadyMs)),
    line('켜는 명령부터 첫 저장 성공까지', (r) => s(r.recovery.firstSaveAfterStartMs)),
    line('DB가 답한 때부터 첫 저장 성공까지', (r) => sinceReady(r.recovery.firstSaveAfterReadyMs)),
    line('DB가 답한 때부터 첫 조회 성공까지', (r) => sinceReady(r.recovery.firstPassAfterReadyMs)),
    line('DB가 답한 뒤의 실패', (r) => r.recovery.failuresAfterReady),
    line('미뤄 둔 저장이 모두 끝나기까지', (r) => s(r.recovery.allHeldSavedAfterReadyMs)),
    line('못 보낸 요청', (r) => r.dropped),
    '',
    head('평균 CPU와 DB 연결', '회', '앱 서버', 'DB', 'k6', '노트북 전체', 'DB 연결 최대'),
  );
  for (const phase of ['전', '중', '후']) {
    results.forEach((r, i) => {
      const c = r.cpu[phase];
      out.push(row(phase, i + 1, pct(c.app), pct(c.db), pct(c.k6), pct(c.all), r.connections[phase].max ?? '연결 안 됨'));
    });
  }
  out.push('', '앱 서버·DB·k6는 코어 하나를 100%로, 노트북 전체는 모든 코어를 100%로 본 값이다.', '');
  return out.join('\n');
}

/** 앱 서버 기록의 '[서버 오류] 어디서: 이름 코드'를 종류별로 센다 */
export function errorTable(log) {
  const counts = new Map();
  for (const [, what] of log.matchAll(/^\[서버 오류\] (.+)$/gm)) counts.set(what, (counts.get(what) ?? 0) + 1);
  if (counts.size === 0) return '없음\n';
  const rows = [...counts].sort((a, b) => b[1] - a[1]).map(([what, n]) => row(what, n));
  return [head('앱 서버가 남긴 오류 (모든 되풀이의 합)', '건'), ...rows, ''].join('\n');
}

export function calibrationTable(list) {
  return [
    head('초당 요청', '저장 p95 ms', '조회 p95 ms', '첫 화면 p95 ms', '막차표 p95 ms', '실패', '못 보낸 요청', '앱 서버 CPU', 'DB CPU', 'k6 CPU', '노트북 전체'),
    ...list.map(({ total, r }) => {
      const p95 = (k) => ms(r.table.find((t) => t.kind === k).p95);
      const c = r.cpu['전'];
      return row(total, ...KINDS.map(p95), r.table.reduce((n, t) => n + t.failed, 0), r.dropped, pct(c.app), pct(c.db), pct(c.k6), pct(c.all));
    }),
    '',
  ].join('\n');
}

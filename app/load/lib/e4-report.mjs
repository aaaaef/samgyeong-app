// E4에서 잰 값을 표로 쓴다. 통행첩 주소와 멱등 키는 받지도 쓰지도 않는다.
const row = (...cells) => `| ${cells.join(' | ')} |`;
const table = (head, rows) => [row(...head), `|${head.map(() => '---').join('|')}|`, ...rows.map((r) => row(...r)), ''].join('\n');
const int = (n) => Math.round(n).toLocaleString('en');
const pct = (n) => `${n.toFixed(2)}%`;
const diff = (n) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}%p`;
const size = (b) => (b >= 2 ** 30 ? `${(b / 2 ** 30).toFixed(2)}GB` : b >= 2 ** 20 ? `${(b / 2 ** 20).toFixed(1)}MB` : `${(b / 1024).toFixed(0)}KB`);
const ms = (n) => (n < 1 ? n.toFixed(2) : n < 100 ? n.toFixed(1) : int(n));

const ratio = (name, list) => table([name, '건수', '원자료', '더미', '차이'], list.map((r) => [r.key, int(r.n), pct(r.source), pct(r.dummy), diff(r.diff)]));

export function seedTables(times, s) {
  const worst = s.pairs.reduce((a, b) => (Math.abs(b.diff) > Math.abs(a.diff) ? b : a));
  return [
    '## 넣은 자료', '',
    table(['귀가 기록', '통행첩', '집계표 줄', '집계표 합'], [[int(s.counts.returns), int(s.counts.passes), int(s.counts.rollup), int(s.counts.rollupSum)]]),
    `원자료 이동 건수 가운데 앱이 받는 6곳 × 13개 귀가 지역은 ${pct(s.covered * 100)}다. 아래 '원자료'는 그 안에서의 비율이다.`, '',
    ratio('귀가 기록의 번화가', s.hubs), ratio('귀가 기록의 귀가 지역', s.regions),
    `번화가와 귀가 지역을 묶은 ${s.pairs.length}칸에서 차이가 가장 큰 칸은 ${worst.key}의 ${diff(worst.diff)}다.`, '',
    ratio('통행첩의 번화가', s.passHubs),
    `가게로 만든 통행첩 ${int(s.shops.passes)}건, 가게 ${s.shops.used}곳. 많은 순으로 12곳이 ${pct(s.shops.top12Share)}를 차지한다.`, '',
    table(['표와 색인', '크기', '색인까지 더한 크기'], s.sizes.map((r) => [r.kind === 'r' ? `**${r.name}**` : r.name, size(r.own), r.kind === 'r' ? size(r.total) : ''])),
    table(['걸린 시간', '초'], Object.entries(times).map(([k, v]) => [k, v.toFixed(1)])),
  ].join('\n');
}

export const areaTable = (list) =>
  table(
    ['범위', '날짜', '원본 합', '집계표 합', '원본 묶음', '집계표 묶음', '10건 미만 묶음', '원본에만', '집계표에만', '같은가'],
    list.map((r) => [r.area, `${r.from}~${r.to}`, int(r.rawSum), int(r.rollupSum), r.rawGroups, r.rollupGroups, r.under10, r.rawOnly, r.rollupOnly, r.same ? '같다' : '**다르다**']),
  );
export const checkTable = (list) => ['## 대조', '', "'원본에만'과 '집계표에만'은 양방향 EXCEPT ALL에 남은 줄 수다. 10건 미만을 숨기기 전의 값이다.", '', areaTable(list)].join('\n');

export const tamperTable = ({ smallest, cases }) =>
  [
    '## 일부러 어긋나게 하기', '',
    `건대에서 가장 작은 묶음(${smallest.region}, ${smallest.n}건)을 한 건만 바꾸고 되돌렸다.`, '',
    table(
      ['바꾼 것', '잡아야 하나', '서울 (원본에만/집계표에만)', '건대 (원본에만/집계표에만)', '맞나'],
      cases.map((c) => [c.name, c.shouldCatch ? '예' : '아니요', ...c.areas.map((a) => `${a.same ? '같다' : '다르다'} (${a.rawOnly}/${a.rollupOnly})`), c.ok ? '맞다' : '**틀리다**']),
    ),
  ].join('\n');

const rowsOf = (s) => `${int(s.estRows)} / ${int(s.rows)}${s.loops > 1 ? ` × ${s.loops}` : ''}`;

export const measureTables = ({ settings, results, extra }) =>
  [
    '## 조회 시간', '',
    table(
      ['범위', '조회', '첫 조회 ms', '예열 뒤 ms (3번의 중앙값)', '3번의 값', 'EXPLAIN 없이 ms (중앙값)'],
      results.map((r) => [r.area, r.label, ms(r.first.ms), `**${ms(r.warm.ms)}**`, r.warmMs.map(ms).join(' · '), ms(r.plainMedian)]),
    ),
    '## 실행 계획 (예열 뒤 중앙값인 회)', '',
    table(
      ['범위', '조회', '스캔 방식', '추가 일꾼', '추정 / 실제 행', '읽고 버린 행', '버퍼 hit / read', '첫 조회 hit / read'],
      results.map((r) => [r.area, r.label, r.warm.scan, r.warm.workers, rowsOf(r.warm), `${int(r.warm.removed)}${r.warm.loops > 1 && r.warm.removed ? ` × ${r.warm.loops}` : ''}`, `${int(r.warm.hit)} / ${int(r.warm.read)}`, `${int(r.first.hit)} / ${int(r.first.read)}`]),
    ),
    "버퍼는 8KB다. 행 뒤의 '× n'은 나눠 읽은 일꾼마다의 평균이라는 뜻이다.", '',
    table(['원본에 더한 색인', '열', '크기', '만든 시간'], extra.map((e) => [e.name, e.columns, size(e.bytes), `${e.s.toFixed(1)}초`])),
    `DB 설정: ${settings.map((s) => `${s.name} ${s.value}`).join(', ')}`, '',
  ].join('\n');

export const saveTable = ({ saves, cells, hot, table: list }) =>
  [
    '## 저장할 때 집계 비용', '',
    `조건마다 ${int(saves)}건씩 3번. '여러 칸'은 ${cells}칸을 돌아가며, '같은 칸'은 ${hot.hub}·${hot.region}·${hot.leave_slot} 하나에 저장했다. p50·p95·초당 건수는 3번의 중앙값이다.`, '',
    table(
      ['조건', '저장', '성공', '실패', 'p50 ms', 'p95 ms', '최대 ms', '초당 건수', '잠금을 기다린 비율', '로그 쓰기를 기다린 비율', '파일 읽기를 기다린 비율'],
      list.map((r) => [r.condition, r.kind === 'both' ? '원본 + 집계표' : '원본만', int(r.saves), r.failed, ms(r.p50), ms(r.p95), ms(r.max), int(r.perSecond), `${r.lockPct.toFixed(0)}%`, `${r.walPct.toFixed(0)}%`, `${r.readPct.toFixed(0)}%`]),
    ),
    '기다린 비율은 저장 중인 연결을 20ms마다 본 표본에서 센 것이다.', '',
  ].join('\n');

export function qrTables({ shops, rows, today, data, results, index, saves, table: list }) {
  const name = shops === 'two' ? '건대의 등록된 두 가게뿐' : '번화가마다 가게 40곳';
  return [
    `## QR 진입 횟수 — ${int(rows)}건, ${name}`, '',
    table(['전체', '28일 안', '두 가게의 몫', '두 가게의 28일 (조회가 세는 것)', '표', 'PK 색인', '넣는 데'],
      [[int(data.total), int(data.inRange), pct((100 * data.two) / data.total), int(data.counted), size(data.tableBytes), size(data.pkBytes), `${data.s.toFixed(1)}초`]]),
    table(['구조', '첫 조회 ms', '예열 뒤 ms (중앙값)', '3번의 값', 'EXPLAIN 없이 ms', '스캔 방식', '일꾼', '추정 / 실제 행', '읽고 버린 행', '버퍼 hit / read'],
      results.map((r) => [r.label, ms(r.first.ms), `**${ms(r.warm.ms)}**`, r.warmMs.map(ms).join(' · '), ms(r.plainMedian), r.warm.scan, r.warm.workers, rowsOf(r.warm), `${int(r.warm.removed)}${r.warm.loops > 1 && r.warm.removed ? ` × ${r.warm.loops}` : ''}`, `${int(r.warm.hit)} / ${int(r.warm.read)}`])),
    `색인 (shop_id, created_at): ${size(index.bytes)}, 만드는 데 ${index.s.toFixed(1)}초. 두 조회의 답은 같았다(실제 ${int(index.answer.real)}, 시연 ${int(index.answer.demo)}). 기준일 ${today}.`, '',
    `QR 기록 한 건 저장. 조건마다 ${int(saves)}건씩 3번, 색인이 있을 때와 없을 때를 번갈아 쟀다.`, '',
    table(['조건', '구조', '성공', '실패', 'p50 ms', 'p95 ms', '3번의 p50', '초당 건수', '로그 쓰기를 기다린 비율', '파일 읽기를 기다린 비율'],
      list.map((r) => [r.condition, r.label, int(r.saves), r.failed, ms(r.p50), ms(r.p95), r.p50s.map(ms).join(' · '), int(r.perSecond), `${r.walPct.toFixed(0)}%`, `${r.readPct.toFixed(0)}%`])),
  ].join('\n');
}

// 앱이 실제로 쓰는 SQL과 계산을 앱 코드에서 가져온다. SQL을 여기 옮겨 적지 않는다.
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

// Node는 '@/…'와 확장자 없는 import를 찾지 못한다. Next.js처럼 찾아 준다
const SRC = new URL('../../src/', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    const inApp = context.parentURL?.startsWith(SRC.href) ?? false;
    const base = specifier.startsWith('@/')
      ? new URL(specifier.slice(2), SRC)
      : inApp && specifier.startsWith('.') ? new URL(specifier, context.parentURL) : null;
    const found = base && [`${base.href}.ts`, `${base.href}/index.ts`].find((url) => existsSync(fileURLToPath(url)));
    return next(found || specifier, context);
  },
});
const { loadReport } = await import(new URL('server/report.ts', SRC).href);
const { ROLLUP_SQL } = await import(new URL('server/rollupSql.ts', SRC).href);
export const { rankHubs } = await import(new URL('core/index.ts', SRC).href);
export const { HUBS, REGION_NAMES, SHOPS, STATIONS, BUFFER_MIN } = await import(new URL('contract/places.ts', SRC).href);

/** today 22:00(한국 시간)에 call을 부르면 앱이 DB에 보내는 문장과 값을 그대로 받아 적는다 */
async function capture(today, table, call) {
  const sent = [];
  const RealDate = Date;
  const fixed = RealDate.parse(`${today}T22:00:00+09:00`);
  // 앱의 연결 묶음 자리에 받아 적기만 하는 것을 넣는다. DB에는 닿지 않는다
  globalThis.samgyeongPool = {
    query: async (text, params) => {
      sent.push({ text, params });
      return { rows: [] };
    },
  };
  globalThis.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]));
    }
    static now() {
      return fixed;
    }
  };
  try {
    await call();
  } finally {
    globalThis.Date = RealDate;
    globalThis.samgyeongPool = undefined;
  }
  const found = sent.filter((q) => q.text.includes(table));
  if (found.length !== 1) throw new Error(`앱에서 ${table}에 보내는 문장을 하나로 정하지 못했다. 앱 코드가 바뀌었는지 본다`);
  return found[0];
}

function swap(text, from, to) {
  if (text.split(from).length !== 2) throw new Error(`A5의 SQL에 '${from}'이 한 번 나와야 한다. 앱 코드가 바뀌었는지 본다`);
  return text.replace(from, to);
}

/**
 * 집계표 조회는 앱의 문장 그대로다. 원본 조회는 같은 문장에서 표 이름과 세는 법만 바꾼 것이라
 * 범위, 상권 조건, 묶음, 정렬이 저절로 같다.
 */
export async function reportQueries(area, today) {
  const { text, params } = await capture(today, 'report_rollup', () => loadReport(area));
  return {
    params,
    rollup: text,
    raw: swap(swap(text, 'sum(n)', 'count(*)'), 'report_rollup', 'return_records'),
  };
}

/** 건대 리포트가 QR 진입 횟수를 세는 문장. 앱의 것 그대로다 */
export const qrCountQuery = (today) => capture(today, 'qr_events', () => loadReport('konkuk'));
/**
 * QR 기록 한 건 저장. 이 파일은 Node가 바로 읽지 못하는 문법을 쓰는 파일을 불러와,
 * 실행하지 않고 소스에서 문장을 꺼낸다.
 */
const qrInserts = readFileSync(new URL('server/qr.ts', SRC), 'utf8').match(/insert into qr_events[^`]*/g) ?? [];
if (qrInserts.length !== 1) throw new Error('앱에서 QR 기록을 저장하는 문장을 찾지 못했다. 앱 코드가 바뀌었는지 본다');
export const QR_SAVE_SQL = qrInserts[0];

/** 귀가 기록 한 건 저장. both는 앱의 문장 그대로, raw는 그 안의 원본 저장 부분만 */
const rawPart = /with inserted as \(\s*(insert into return_records[\s\S]*?do nothing)\s+returning/.exec(ROLLUP_SQL)?.[1];
if (!rawPart) throw new Error('A3의 SQL에서 원본 저장 부분을 찾지 못했다. 앱 코드가 바뀌었는지 본다');
export const SAVE_SQL = { both: ROLLUP_SQL, raw: rawPart };

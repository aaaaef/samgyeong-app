// 실험 A. 휴대폰 한 대로 DB가 멈추기 전, 멈춘 동안, 다시 켠 뒤를 차례로 써 본다.
import { chromium } from '@playwright/test';
import { retryDelay, TIMEOUT_MS } from '../../src/guest/retry.ts';
import { APP_URL, assertLocalUrl, mask, sleep, sleepUntil } from './guard.mjs';
import { emptyTables, outage, query } from './postgres.mjs';

const PENDING = '아직 저장하지 못했어요. 연결되면 자동으로 보낼게요';
const LETTER =
  '[삼경] 건대입구에서 만나요\n23:08 대화행 (막차 23:28)\n23:11 부평행 (막차 23:31)\n23:11 서현행 (막차 23:31)\n평일 지하철 막차 기준';
/**
 * 복구 뒤 저절로 이어지기를 기다리는 한도. 앱은 저장도 조회도 실패하고 5초·15초·60초 뒤, 그 뒤로 60초마다
 * 다시 한다. 복구 직전에 실패했다면 가장 긴 간격을 기다린 뒤 요청 하나가 끝날 때까지다.
 */
const AUTO_LIMIT_MS = retryDelay(Infinity) + TIMEOUT_MS + 5000;
const WAIT = 8000;
/** 화면을 띄웠을 때 눈으로 볼 수 있게 확인마다 멈추는 시간 */
const SHOW_MS = 1000;

const PHONE = {
  viewport: { width: 390, height: 780 },
  hasTouch: true,
  locale: 'ko-KR',
  timezoneId: 'Asia/Seoul',
  serviceWorkers: 'allow',
  baseURL: APP_URL,
};

const launch = (headed, left) =>
  chromium.launch({ headless: !headed, args: headed ? [`--window-position=${left},0`, '--window-size=410,900'] : [] });

const at = (page, id) => page.getByTestId(id);
const expectMin = (page, id, min) =>
  page.locator(`[data-testid="${id}"][data-min="${min}"]`).waitFor({ timeout: WAIT });

async function addMember(page, station) {
  await at(page, 'add-member').click();
  await at(page, `station-option-${station}`).click();
}

/** 서비스 워커가 이 화면을 맡고 통행첩 사본을 남길 때까지 기다린다 */
const passKept = (page) =>
  page.waitForFunction(async () => {
    if (!navigator.serviceWorker.controller) return false;
    return Boolean(await (await caches.open('samgyeong-passes-v1')).match(location.pathname));
  }, undefined, { timeout: 30_000, polling: 200 });

async function countsFor(table, key) {
  const [{ n }] = await query(`select count(*)::int as n from ${table} where idempotency_key = $1`, [key]);
  return n;
}
async function totals() {
  const [row] = await query(`select
    (select count(*)::int from passes) as passes,
    (select count(*)::int from return_records) as returns,
    (select coalesce(sum(n), 0)::int from report_rollup) as rollup,
    (select count(*)::int from qr_events) as scans`);
  return row;
}

/**
 * @param {{ demo: boolean, outageMs: number, makeAtMs: number, headed: boolean, say(text: string): void }} options
 * makeAtMs: DB가 꺼진 때부터 통행첩 만들기를 누르기까지
 */
export async function runFlow({ demo, outageMs, makeAtMs, headed, say }) {
  assertLocalUrl(APP_URL);
  await emptyTables();
  const phone = await launch(headed, 0);
  const friend = await launch(headed, 430);
  try {
    const context = await phone.newContext(PHONE);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const page = await context.newPage();
    page.setDefaultTimeout(WAIT);
    const newcomer = await (await friend.newContext(PHONE)).newPage();
    newcomer.setDefaultTimeout(WAIT);

    const posts = []; // { path, key, t, status } 키는 세는 데만 쓰고 기록에 남기지 않는다
    page.on('request', (r) => {
      if (r.method() !== 'POST') return;
      const post = { path: new URL(r.url()).pathname, key: r.postDataJSON()?.idempotencyKey, t: Date.now(), status: null };
      posts.push(post);
      r.response().then((res) => (post.status = res?.status() ?? null), () => {});
    });
    const sentTo = (path, key) => posts.filter((p) => p.path === path && (!key || p.key === key));
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(mask(e.message)));

    /** 친구의 화면이 스스로 한 조회. 주소는 남기지 않는다 */
    const looks = [];
    newcomer.on('request', (r) => {
      if (!new URL(r.url()).pathname.startsWith('/api/passes/')) return;
      const look = { t: Date.now(), status: null };
      looks.push(look);
      r.response().then((res) => (look.status = res?.status() ?? null), () => {});
    });

    /* ---- 1. DB가 켜져 있을 때 ---- */
    await page.goto(`/?demo=${demo ? 1 : 0}`);
    if (demo) await at(page, 'demo-add-seohyeon').click();
    else for (const s of ['daehwa', 'bupyeong', 'seohyeon']) await addMember(page, s);
    await page.locator('[data-testid="top-hub"][data-hub="konkuk"]').waitFor();
    await page.getByRole('link', { name: '통행첩 만들기' }).click();
    await at(page, 'make-pass').click();
    await page.waitForURL(/\/p\/[\w-]{22}$/);
    await expectMin(page, 'group-leave', 1388);
    const passPath = new URL(page.url()).pathname;
    await passKept(page);
    const before = await totals();
    say('통행첩 하나를 만들어 열었다');

    /* ---- 2. DB가 멈춘 동안 ---- */
    let down;
    const isDown = new Promise((r) => (down = r));
    const restored = outage(outageMs, {
      onDown: (t) => (say('DB가 멈췄다'), down(t)),
      onStart: () => say('DB를 다시 켠다'),
      onReady: (t) => say(`DB가 다시 답한다 (멈춘 시간 ${((t.ready - t.down) / 1000).toFixed(1)}초)`),
    });
    restored.catch(() => down(null));
    const times = await isDown;
    if (!times) await restored; // 멈추지 못했으면 여기서 그 오류로 끝난다

    const checks = [];
    const check = async (name, run) => {
      const from = Date.now();
      const row = { name, ok: true, note: '', atMs: from - times.down, ms: 0 };
      try {
        row.note = (await run()) ?? '';
      } catch (error) {
        row.ok = false;
        row.note = mask(error.message).split('\n')[0];
      }
      row.ms = Date.now() - from;
      row.endedAt = Date.now();
      checks.push(row);
      say(`  ${row.ok ? '됨' : '안 됨'} · ${name}${row.note ? ` (${row.note})` : ''}`);
      if (headed) await sleep(SHOW_MS);
    };

    // 링크만 받은 친구. 이 휴대폰에는 앱도 서비스 워커도 없다
    const friendOpens = (async () => {
      const from = Date.now();
      const res = await newcomer.goto(passPath);
      const opened = await newcomer.locator('[data-testid="group-leave"], [data-testid="pass-problem"]').first()
        .getAttribute('data-testid');
      return { opened: opened === 'group-leave', status: res.status(), ms: Date.now() - from };
    })();
    friendOpens.catch(() => {});

    await check('이미 열어 둔 통행첩 화면', async () => {
      await expectMin(page, 'group-leave', 1388);
      if (!demo) return '';
      // 일반 모드에서는 지금 시각에 따라 단추가 꺼져 있을 수 있어 시연 모드에서만 눌러 본다
      await at(page, 'bell-toggle').click();
      await page.locator('[data-testid="bell"][data-on="true"]').waitFor();
      return '종도 켜진다';
    });
    await check('새로고침한 통행첩', async () => {
      const res = await page.reload();
      await expectMin(page, 'group-leave', 1388);
      return res.fromServiceWorker() ? '기기에 남은 사본' : '서버 응답';
    });
    await check('첫 화면 순위 계산', async () => {
      await page.goto('/');
      await page.locator('[data-testid="top-hub"][data-hub="konkuk"]').waitFor();
      await at(page, 'remove-member-2').click();
      await page.locator('[data-testid="top-hub"][data-hub="hongdae"]').waitFor();
      await addMember(page, 'seohyeon');
      await page.locator('[data-testid="top-hub"][data-hub="konkuk"]').waitFor();
      return '서현을 빼면 홍대, 더하면 건대';
    });
    await check('가게 QR 화면', async () => {
      await page.goto('/s/konkuk-a');
      await expectMin(page, 'group-leave', 1387);
    });
    await check('건대 행사 추천', async () => {
      await page.goto('/report/konkuk');
      await at(page, 'apply-recommendation').click();
      await expectMin(page, 'event-start', 1360);
      return '22:40 추천을 적용';
    });
    await check('서울 리포트의 공개 자료', async () => {
      await page.goto('/report/seoul');
      await page.locator('[data-testid="seoul-total"]').waitFor();
      const hours = Math.round(Number(await at(page, 'seoul-total').getAttribute('data-hours')));
      if (hours !== 3203) throw new Error(`잘린 밤 합이 ${hours}`);
      await page.getByText('앱 기록을 지금 불러오지 못했어요').waitFor();
      return '앱에서 모은 기록만 비고 안내가 나온다';
    });

    await page.goto('/make?hub=konkuk');
    await at(page, 'make-pass').waitFor();
    if (!demo) await at(page, 'consent').check();
    await sleepUntil(times.down + makeAtMs);
    const madeAt = Date.now();
    await check('새 통행첩: 저장 대기와 글로 복사하기', async () => {
      await at(page, 'make-pass').click();
      await page.locator('[data-testid="make-status"][data-state="pending"]').waitFor();
      if (!(await at(page, 'make-status').textContent()).includes(PENDING)) throw new Error('대기 문구가 다르다');
      await at(page, 'copy-text').click();
      await page.getByText('글을 복사했어요').waitFor();
      const text = (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');
      if (text !== LETTER) throw new Error('복사한 글이 다르다');
      return `저장 요청 응답 ${sentTo('/api/passes').at(-1).status}`;
    });
    const key = sentTo('/api/passes').at(-1).key;
    const friendDuring = await friendOpens;
    say(`  ${friendDuring.opened ? '됨' : '안 됨'} · 링크를 처음 여는 친구 (HTTP ${friendDuring.status})`);

    /* ---- 3. 다시 켠 뒤. 아무것도 누르지 않는다 ---- */
    const recovered = await restored;
    const inTime = checks.every((c) => c.endedAt < recovered.start);
    const saved = page.locator('[data-testid="make-status"][data-state="saved"]');
    const until = recovered.ready + AUTO_LIMIT_MS;
    // 친구의 화면도 같은 때부터 손대지 않고 지켜본다
    const friendOpened = newcomer.locator('[data-testid="group-leave"][data-min="1388"]')
      .waitFor({ timeout: Math.max(1, until - Date.now()) }).then(() => Date.now(), () => null);
    const auto = await saved.waitFor({ timeout: Math.max(1, until - Date.now()) }).then(() => true, () => false);
    const savedAt = Date.now();
    let reopened = null;
    if (!auto) {
      say(`  복구하고 ${AUTO_LIMIT_MS / 1000}초 안에 저절로 저장되지 않았다. 화면을 다시 연다`);
      await page.goto('/');
      reopened = await at(page, 'outbox-link').waitFor().then(() => true, () => false);
    } else {
      say(`저절로 저장됐다. 복구하고 ${((savedAt - recovered.ready) / 1000).toFixed(1)}초 뒤`);
    }
    // 귀가 기록은 통행첩 바로 다음에 보낸다
    const returnKey = sentTo('/api/returns').at(-1)?.key;
    if (returnKey) {
      for (let i = 0; i < 50 && (await countsFor('return_records', returnKey)) === 0; i++) await sleep(100);
    }
    const after = await totals();
    const tries = sentTo('/api/passes', key);
    const create = {
      auto,
      reopened,
      madeAtMs: madeAt - times.down,
      recoveryToSavedMs: auto ? savedAt - recovered.ready : null,
      tries: tries.map((p) => ({ atMs: p.t - times.down, status: p.status })),
      keys: new Set(sentTo('/api/passes').slice(1).map((p) => p.key)).size,
      rowsForKey: await countsFor('passes', key),
      passesAdded: after.passes - before.passes,
    };
    const returns = {
      requests: sentTo('/api/returns').length,
      keys: new Set(sentTo('/api/returns').map((p) => p.key)).size,
      sameKeyAsPass: sentTo('/api/returns').some((p) => p.key === key),
      rowsAdded: after.returns - before.returns,
      rollupAdded: after.rollup - before.rollup,
    };
    const lostScans = sentTo('/api/qr').length - (after.scans - before.scans);

    await page.locator('[data-testid="saved-link"], [data-testid="outbox-link"]').first().click();
    await expectMin(page, 'group-leave', 1388);

    const openedAt = await friendOpened;
    const friendAuto = openedAt !== null;
    let openedAfterPress = null;
    if (friendAuto) say(`링크를 처음 연 친구: 누르지 않고 열렸다. 복구하고 ${((openedAt - recovered.ready) / 1000).toFixed(1)}초 뒤`);
    else {
      // 저절로 열리지 않으면 실패다. 눌러서는 열리는지만 마저 본다
      await at(newcomer, 'pass-retry').click().catch(() => {});
      openedAfterPress = await expectMin(newcomer, 'group-leave', 1388).then(() => true, () => false);
      say(`링크를 처음 연 친구: ${AUTO_LIMIT_MS / 1000}초 안에 저절로 열리지 않았다. 누르니 ${openedAfterPress ? '열렸다' : '열리지 않았다'}`);
    }

    /* ---- 4. 저장은 됐는데 응답을 잃은 경우 ---- */
    const lost = await loseAnswers({ page, demo, sentTo, totals });
    say(`응답을 잃은 저장: 같은 키로 ${lost.passTries}번 보내 통행첩 ${lost.passRows}개`);

    if (headed) await sleep(2000);
    return {
      demo,
      times: {
        stopTookMs: recovered.down - recovered.stop,
        startToReadyMs: recovered.ready - recovered.start,
        downMs: recovered.ready - recovered.down,
      },
      checks: checks.map(({ endedAt, ...c }) => c),
      checksInTime: inTime,
      friend: {
        during: friendDuring,
        auto: friendAuto,
        recoveryToOpenMs: friendAuto ? openedAt - recovered.ready : null,
        openedAfterPress,
        looks: looks.map((l) => ({ atMs: l.t - times.down, status: l.status })),
      },
      create,
      returns,
      lostScans,
      lost,
      pageErrors,
    };
  } finally {
    await phone.close();
    await friend.close();
  }
}

/** 서버가 커밋하고 보낸 첫 응답을 브라우저에 닿기 전에 끊는다. 그 뒤로는 손대지 않는다 */
async function loseAnswers({ page, demo, sentTo, totals }) {
  const before = await totals();
  const from = { passes: sentTo('/api/passes').length, returns: sentTo('/api/returns').length };
  const committed = {}; // 끊는 순간 DB에 이미 있던 줄 수
  for (const [path, table] of [['/api/passes', 'passes'], ['/api/returns', 'return_records']]) {
    await page.route(`**${path}`, async (route) => {
      if (table in committed) return route.continue();
      committed[table] = 0;
      const res = await route.fetch();
      committed[table] = await countsFor(table, route.request().postDataJSON().idempotencyKey);
      committed[`${table}Status`] = res.status();
      await route.abort('connectionreset');
    });
  }
  await page.goto('/make?hub=konkuk');
  await at(page, 'make-pass').waitFor();
  if (!demo) await at(page, 'consent').check();
  await at(page, 'make-pass').click();
  await page.locator('[data-testid="make-status"][data-state="pending"]').waitFor();
  const pendingAt = Date.now();
  await page.locator('[data-testid="make-status"][data-state="saved"]').waitFor({ timeout: 30_000 });
  const savedMs = Date.now() - pendingAt;
  const passes = sentTo('/api/passes').slice(from.passes);
  if (!demo) {
    for (let i = 0; i < 50 && sentTo('/api/returns').at(-1).status === null; i++) await sleep(100);
  }
  const returns = sentTo('/api/returns').slice(from.returns);
  const after = await totals();
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  return {
    committedBeforeCut: committed.passes,
    passTries: passes.length,
    passKeys: new Set(passes.map((p) => p.key)).size,
    resendStatus: passes.at(-1).status,
    passRows: after.passes - before.passes,
    savedMs,
    returnCommittedBeforeCut: committed.return_records ?? 0,
    returnTries: returns.length,
    returnKeys: new Set(returns.map((p) => p.key)).size,
    returnRows: after.returns - before.returns,
    rollupAdded: after.rollup - before.rollup,
  };
}

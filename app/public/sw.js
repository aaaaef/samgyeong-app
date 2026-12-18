/*
 * 오프라인 조회 (명세 7번). 저장된 화면은 통신이 안 될 때만 쓴다. 통신이 되면 늘 새 화면이 먼저다.
 *   - S1·대문·S2·S4와 막차표는 설치할 때 미리 받는다
 *   - 통행첩은 연 적 있는 것만, 만료 시각과 함께 남긴다. 만료는 기기의 실제 시각으로 본다
 *   - GET만 다룬다. 저장 요청과 다시 보내기는 화면 코드(src/guest/outbox)가 한다
 * 시연 시계는 여기서 쓰지 않는다.
 * 맨 아래에 알림 종(명세 B1-1)이 있다. 저장된 화면과는 상관없이 알림만 보여 준다.
 */

const SCREENS = 'samgyeong-screens-v1';
const ASSETS = 'samgyeong-assets-v1';
const PASSES = 'samgyeong-passes-v1';

/** 가게와 막차표가 바뀌면 같이 고친다. src/guest/offline.test.ts가 contract와 대조한다 */
const SCREEN_PATHS = ['/', '/start', '/make', '/s/konkuk-a', '/s/konkuk-b'];
const TIMETABLE = '/data/timetable.v1.json';

const PASS_PATH = /^\/p\/[A-Za-z0-9_-]{22}$/;
const TIMETABLE_PATH = /^\/data\/timetable\.v\d+\.json$/;
/** 신호는 잡히는데 답이 없을 때, 저장된 화면을 대신 보여 주기까지 기다리는 시간 */
const SLOW_MS = 4000;

const BUILD = 'x-samgyeong-build';
const EXPIRES = 'x-samgyeong-expires';

/* ---- 저장 ---- */

/**
 * Next가 HTML에 적어 두는 배포 이름. 새로 배포됐는지 알아볼 때 쓴다.
 * 배포 id(NEXT_DEPLOYMENT_ID)가 있는 빌드는 <html data-dpl-id>에, 없는 빌드는 b에 적는다.
 * 둘 다 없으면 새 배포를 알아보지 못할 뿐, 통신이 될 때 새 화면이 먼저인 것은 같다.
 */
const buildOf = (html) =>
  html.match(/<html[^>]*\sdata-dpl-id="([^"]+)"/)?.[1] ??
  html.match(/\\"b\\":\\"([\w-]+)\\"/)?.[1] ??
  'unknown';
/** 배포 id가 있으면 주소 끝에 ?dpl=이 붙는다. 저장하고 비교할 때 늘 붙은 그대로 쓴다 */
const assetsOf = (html) => new Set(html.match(/\/_next\/static\/[^"'\\\s<>()]+/g) ?? []);
const isHtml = (res) => (res.headers.get('content-type') ?? '').includes('text/html');
const usable = (res) => res.ok && !res.redirected && isHtml(res);

const copyOf = (html, extra = {}) =>
  new Response(html, {
    headers: { 'content-type': 'text/html; charset=utf-8', [BUILD]: buildOf(html), ...extra },
  });

/** 화면이 쓰는 스크립트와 스타일도 함께 남긴다. 하나라도 못 받으면 그 화면을 저장하지 않는다 */
async function keepAssets(html) {
  const cache = await caches.open(ASSETS);
  await Promise.all(
    [...assetsOf(html)].map(async (path) => {
      if (!(await cache.match(path))) await cache.add(path);
    }),
  );
}

async function keepScreen(path, html) {
  await keepAssets(html);
  await (await caches.open(SCREENS)).put(path, copyOf(html));
}

/** 응답이 '열 수 있는 통행첩'일 때만 남긴다. 없거나 만료됐으면 남긴 사본도 버린다 */
async function keepPass(path, html) {
  const state = html.match(/data-pass-state="(\w+)"/)?.[1];
  const expires = html.match(/data-pass-expires="([^"]+)"/)?.[1];
  const cache = await caches.open(PASSES);
  if (state === 'ok' && Date.parse(expires) > Date.now()) {
    await keepAssets(html);
    await cache.put(path, copyOf(html, { [EXPIRES]: expires }));
  } else if (state === 'expired' || state === 'not_found') {
    await cache.delete(path);
  }
  return state;
}

/** 아직 만료되지 않은 사본. 만료된 것은 열지 않고 버린다 */
async function keptPass(path) {
  const cache = await caches.open(PASSES);
  const copy = await cache.match(path);
  if (!copy) return { copy: null, expired: false };
  // 만료 시각을 읽을 수 없는 사본도 버린다
  if (Date.parse(copy.headers.get(EXPIRES)) > Date.now()) return { copy, expired: false };
  await cache.delete(path);
  return { copy: null, expired: true };
}

async function dropExpiredPasses() {
  const cache = await caches.open(PASSES);
  await Promise.all((await cache.keys()).map((r) => keptPass(new URL(r.url).pathname)));
}

/* ---- 새 배포 ---- */

async function fetchHtml(path) {
  const res = await fetch(path, { cache: 'no-store' });
  if (!usable(res)) throw new Error(`${path} 응답 ${res.status}`);
  return res.text();
}

async function staleIn(cacheName, paths, build) {
  const cache = await caches.open(cacheName);
  const stale = [];
  for (const path of paths) {
    const copy = await cache.match(path);
    if (!copy || copy.headers.get(BUILD) !== build) stale.push(path);
  }
  return stale;
}

let refreshing = null;

/**
 * 통신이 될 때 받은 화면의 빌드가 저장된 것과 다르면 새로 배포된 것이다. 저장된 화면을
 * 모두 새로 받고 옛 스크립트를 지운다. 빠진 화면이 있을 때도 여기서 채운다.
 */
function refresh(build) {
  refreshing ??= (async () => {
    const passPaths = (await (await caches.open(PASSES)).keys()).map((r) => new URL(r.url).pathname);
    const screens = await staleIn(SCREENS, SCREEN_PATHS, build);
    const passes = await staleIn(PASSES, passPaths, build);
    if (screens.length + passes.length === 0) return;

    const done = await Promise.allSettled([
      ...screens.map(async (p) => keepScreen(p, await fetchHtml(p))),
      ...passes.map(async (p) => keepPass(p, await fetchHtml(p))),
      keepTimetable(),
    ]);
    // 다 받지 못했으면 옛 화면이 쓰는 파일을 남겨 둔다. 다음에 다시 시도한다
    if (done.every((d) => d.status === 'fulfilled')) await dropOldAssets();
  })().finally(() => {
    refreshing = null;
  });
  return refreshing;
}

async function keepTimetable() {
  const res = await fetch(TIMETABLE, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`막차표 응답 ${res.status}`);
  await (await caches.open(SCREENS)).put(TIMETABLE, res);
}

async function dropOldAssets() {
  const used = new Set();
  for (const name of [SCREENS, PASSES]) {
    const cache = await caches.open(name);
    for (const request of await cache.keys()) {
      const copy = await cache.match(request);
      if (copy && isHtml(copy)) for (const path of assetsOf(await copy.text())) used.add(path);
    }
  }
  const versions = new Set([...used].map((path) => new URL(path, self.location.origin).search));
  const assets = await caches.open(ASSETS);
  for (const request of await assets.keys()) {
    const { pathname, search } = new URL(request.url);
    // 글꼴은 HTML이 아니라 스타일에 적혀 있어 여기서 쓰임을 알 수 없다. 지금 배포의 것이면 둔다
    const font = pathname.startsWith('/_next/static/media/') && versions.has(search);
    if (!font && !used.has(pathname + search)) await assets.delete(request);
  }
}

/* ---- 조회 ---- */

/** 통신이 먼저다. 끊겼거나 늦거나 서버가 5xx를 주면 저장된 것을 쓴다 */
async function networkFirst(network, fallback) {
  const slow = new Promise((resolve) => setTimeout(resolve, SLOW_MS));
  const first = await Promise.race([network.catch(() => undefined), slow]);
  if (first && first.status < 500) return first;
  return (await fallback()) ?? network;
}

function openScreen(event, path) {
  const network = fetch(event.request);
  const kept = network.then(async (res) => {
    if (!usable(res)) return;
    const html = await res.clone().text();
    await keepScreen(path, html);
    await refresh(buildOf(html));
  });
  event.waitUntil(kept.catch(() => {}));
  return networkFirst(network, async () => (await caches.open(SCREENS)).match(path));
}

function openPass(event, path) {
  const answer = fetch(event.request).then(async (res) => {
    const html = usable(res) ? await res.clone().text() : '';
    return { res, html };
  });
  event.waitUntil(
    answer
      .then(async ({ html }) => {
        if (!html) return;
        await keepPass(path, html);
        await refresh(buildOf(html));
      })
      .catch(() => {})
      .then(dropExpiredPasses),
  );

  let expired = false;
  const kept = async () => {
    const found = await keptPass(path);
    expired ||= found.expired;
    return found.copy ?? undefined;
  };
  const network = answer.then(async ({ res, html }) =>
    // 서버는 살아 있지만 DB가 멈췄을 때도 남겨 둔 통행첩을 보여 준다
    html.includes('data-pass-state="unavailable"') ? ((await kept()) ?? res) : res,
  );
  return networkFirst(network, kept).catch(() => offlinePage(expired));
}

async function openAsset(event) {
  const cache = await caches.open(ASSETS);
  const copy = await cache.match(event.request, { ignoreVary: true });
  if (copy) return copy;
  const res = await fetch(event.request);
  // 개발 서버의 파일은 이름이 같아도 내용이 바뀐다. 바뀌지 않는다고 적힌 것만 남긴다
  if (res.ok && (res.headers.get('cache-control') ?? '').includes('immutable')) {
    event.waitUntil(cache.put(event.request, res.clone()).catch(() => {}));
  }
  return res;
}

function openTimetable(event, path) {
  const network = fetch(event.request);
  const copied = network.then((res) => (res.ok ? res.clone() : null));
  event.waitUntil(
    copied
      .then(async (copy) => copy && (await caches.open(SCREENS)).put(path, copy))
      .catch(() => {}),
  );
  return networkFirst(network, async () =>
    (await caches.open(SCREENS)).match(path, { ignoreVary: true }),
  );
}

/** 통신이 없고 보여 줄 사본도 없는 통행첩 */
function offlinePage(expired) {
  const [title, text] = expired
    ? ['기간이 지난 통행첩이에요', '오늘 만날 동네를 새로 골라 주세요.']
    : ['연결이 끊겨 통행첩을 열 수 없어요', '이 휴대폰에서 연 적 있는 통행첩만 연결 없이 볼 수 있어요.'];
  const html = `<!doctype html><html lang="ko"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>통행첩 · 삼경</title>
<style>body{margin:0 auto;max-width:430px;padding:48px 20px;box-sizing:border-box;background:#1d2642;color:#ebe1c9;font-family:sans-serif;line-height:1.5;word-break:keep-all}
h1{margin:0 0 8px;font:700 23px/1.35 'Noto Serif KR',AppleMyungjo,Batang,serif}p{margin:0}
a{display:grid;place-items:center;min-height:52px;margin-top:12px;border:1px solid #ebe1c9;border-radius:8px;color:inherit;font-weight:700;text-decoration:none}
a:first-of-type{margin-top:24px;border-color:#ad3a2c;background:#ad3a2c;color:#fff}</style>
<main data-testid="offline-page"><h1>${title}</h1><p>${text}</p>
${expired ? '' : '<a href="">다시 시도하기</a>'}<a href="/">만날 동네 고르기</a></main></html>`;
  return new Response(html, {
    status: expired ? 410 : 503,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
  });
}

/* ---- 사건 ---- */

self.addEventListener('install', (event) => {
  // 몇 개를 못 받아도 설치한다. 다음에 화면을 열 때 refresh가 채운다
  event.waitUntil(
    Promise.allSettled([
      ...SCREEN_PATHS.map(async (p) => keepScreen(p, await fetchHtml(p))),
      keepTimetable(),
    ]).then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const name of await caches.keys()) {
        const ours = name.startsWith('samgyeong-');
        if (ours && ![SCREENS, ASSETS, PASSES].includes(name)) await caches.delete(name);
      }
      await dropExpiredPasses();
      await self.clients.claim();
    })(),
  );
});

// 화면 안에서 옮겨 간 통행첩은 HTML을 받지 않으므로, 화면이 남겨 달라고 알려 준다
self.addEventListener('message', (event) => {
  const { type, path } = event.data ?? {};
  if (type !== 'keep-pass' || !PASS_PATH.test(path)) return;
  event.waitUntil(
    (async () => {
      if ((await keptPass(path)).copy) return;
      await keepPass(path, await fetchHtml(path));
    })().catch(() => {}),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const { origin, pathname } = new URL(request.url);
  if (origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    if (SCREEN_PATHS.includes(pathname)) event.respondWith(openScreen(event, pathname));
    else if (PASS_PATH.test(pathname)) event.respondWith(openPass(event, pathname));
  } else if (pathname.startsWith('/_next/static/')) {
    event.respondWith(openAsset(event));
  } else if (TIMETABLE_PATH.test(pathname)) {
    event.respondWith(openTimetable(event, pathname));
  }
});

/* ---- 알림 종 (명세 B1-1) ---- */

// 받으면 늘 알림을 보여 준다. 보여 주지 않으면 아이폰이 구독을 끊는다.
// 통행첩 주소, 귀가역, 막차 시각은 넣지 않는다. 서버도 모른다
self.addEventListener('push', (event) => {
  event.waitUntil(
    self.registration.showNotification('삼경 · 인정 종', {
      body: '지금 일어날 시간이에요. 눌러서 통행첩을 열어요',
      tag: 'samgyeong-bell',
      icon: '/icons/icon-192.png',
    }),
  );
});

// 열려 있는 통행첩 화면이 있으면 그 창으로, 없으면 /bell이 기기에 켜 둔 종의 통행첩을 찾아 연다
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const open = windows.find((c) => PASS_PATH.test(new URL(c.url).pathname));
      if (open) return open.focus();
      return self.clients.openWindow('/bell');
    })().catch(() => {}),
  );
});

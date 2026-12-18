/*
 * 자개 도시 그림을 짓는다 (명세 S1). 그림과 무늬는 모두 직접 쓴 SVG다. 받은 그림과 사진은 없다.
 * 가볍게 하려고 처음 한 번만 그려 비트맵으로 굽는다. 멈춘 것(도시, 달, 종, 열차)은 구운 그림이고,
 * 움직임은 그 위에서 위치와 투명도만 바꾼다. 창의 불빛만 가벼운 단색 네모로 따로 둔다.
 * 밖으로 나가는 요청은 없다. 구운 그림은 data: 와 blob: 주소다.
 */

export interface Scene {
  /** 문서에 한 번만 두는 무늬 정의. 카드의 종 판도 함께 쓴다 */
  defs: string;
  /** 그림 한 벌의 HTML. 첫 화면과 인트로가 같은 것을 쓴다 */
  html: string;
  /** 1위 카드의 종 판: 흑칠 판에 자개로 박은 종각과 인정 종 */
  panel: string;
}

const NS = 'xmlns="http://www.w3.org/2000/svg"';
const n = (v: number) => Math.round(v * 10) / 10;
const rep = (len: number, fn: (i: number) => string) => Array.from({ length: len }, (_, i) => fn(i)).join('');

/** 한국 범종. 흰 곳이 자개, 검은 선이 끊음질 자리: 용뉴와 음통, 어깨띠, 유곽과 유두, 당좌, 아래띠 */
export const BELL_ART = `<rect x="56.5" y="2" width="7" height="19" rx="1.5" fill="#fff"/>
<path d="M44 22 C37 3 54 2 60 12 C66 2 83 3 76 22" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/>
<path d="M60 19 C83 19 92 29 96 52 C101 82 104 110 100 147 C85 153 35 153 20 147 C16 110 19 82 24 52 C28 29 37 19 60 19 Z" fill="#fff"/>
<g fill="none" stroke="#000" stroke-width="2.2">
<path d="M27 40 C45 45 75 45 93 40 M25 49 C45 54 75 54 95 49 M19 128 C40 134 80 134 101 128 M19.5 139 C40 145 80 145 100.5 139"/>
<rect x="47" y="57" width="26" height="26" rx="1"/><path d="M23.5 58 H32 V82 H21.5 M96.5 58 H88 V82 H98.5"/>
<circle cx="60" cy="108" r="11"/><circle cx="60" cy="108" r="5"/>
<path d="M60 97 V119 M49 108 H71 M52.2 100.2 L67.8 115.8 M67.8 100.2 L52.2 115.8" stroke-width="1.2"/>
<path d="M24 100 C30 96 36 98 40 104 C36 108 30 109 25 106 M96 100 C90 96 84 98 80 104 C84 108 90 109 95 106" stroke-width="1.4"/>
</g>
<g fill="#000"><circle cx="53.5" cy="63.5" r="2"/><circle cx="60" cy="63.5" r="2"/><circle cx="66.5" cy="63.5" r="2"/><circle cx="53.5" cy="70" r="2"/><circle cx="60" cy="70" r="2"/><circle cx="66.5" cy="70" r="2"/><circle cx="53.5" cy="76.5" r="2"/><circle cx="60" cy="76.5" r="2"/><circle cx="66.5" cy="76.5" r="2"/><circle cx="27" cy="64" r="1.8"/><circle cx="26.5" cy="70" r="1.8"/><circle cx="26" cy="76" r="1.8"/><circle cx="93" cy="64" r="1.8"/><circle cx="93.5" cy="70" r="1.8"/><circle cx="94" cy="76" r="1.8"/></g>`;

/** 1위 카드의 종각: 빛 고리 두 겹, 지붕과 기둥, 종을 다는 줄. 종은 따로 구워 흔든다 */
const PANEL_ART = `<g fill="none" stroke="url(#gpearl)" stroke-width="0.7" opacity="0.75"><circle cx="46" cy="72" r="35" stroke-dasharray="90 10 20 6 34 12"/><circle cx="46" cy="72" r="40" stroke-dasharray="16 24 3 6 70 11"/></g>
<path d="M3.5 25 C18 29.5 74 29.5 88.5 25 L78.5 14.5 C66 11 26 11 13.5 14.5 Z M19 8.5 H73 V12 H19 Z M12 29.5 H80 V33 H12 Z M11 33 H15 V117 H11 Z M77 33 H81 V117 H77 Z M5 117 H87 V121 H5 Z" fill="url(#shell)" stroke="#0b0c12" stroke-width="0.9" stroke-linejoin="round"/>
<path d="M20 12 L8 26 M25.5 12 L16.5 27.5 M31 12 L25 28.2 M36.5 12 L33.5 28.6 M41.5 12 L40 28.8 M46 12 V28.8 M50.5 12 L52 28.8 M55.5 12 L58.5 28.6 M61 12 L67 28.2 M66.5 12 L75.5 27.5 M72 12 L84 26" stroke="#0b0c12" stroke-width="0.8" fill="none"/>
<path d="M46 33 V39" stroke="#f3eee8" stroke-width="1.2"/>`;

const PEARL =
  '<linearGradient id="gpearl" x2=".85" y2=".45" spreadMethod="reflect"><stop stop-color="#71cfc6"/><stop offset=".23" stop-color="#f7f2d5"/><stop offset=".42" stop-color="#f3c4d4"/><stop offset=".56" stop-color="#a7a0cc"/><stop offset=".78" stop-color="#9de7dc"/><stop offset="1" stop-color="#fff1d8"/></linearGradient>';
const STAR = '<g id="star" fill="url(#gpearl)"><path d="M0-6Q.6-.6 4 0Q.6.6 0 6Q-.6.6-4 0Q-.6-.6 0-6"/></g>';

/** SVG 글을 한 번 그려 비트맵 주소로 바꾼다. 굽지 못하는 브라우저에서는 SVG 그림을 그대로 쓴다 */
function bake(svg: string, w: number, h: number, scale: number, asData = false): Promise<string> {
  return new Promise((done) => {
    const src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const im = new Image();
    im.onerror = () => done(src);
    im.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = Math.round(w * scale);
        c.height = Math.round(h * scale);
        c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
        if (asData) done(c.toDataURL('image/png'));
        else c.toBlob((b) => done(b ? URL.createObjectURL(b) : src));
      } catch {
        done(src);
      }
    };
    im.src = src;
  });
}

async function build(): Promise<Scene> {
  // 늘 같은 그림이 나오게 씨앗이 정해진 난수를 쓴다
  let seed = 41;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // 1) 자개 무늬 한 조각을 굽는다. 노이즈 필터는 여기서 한 번만 돈다
  const tile = await bake(
    `<svg ${NS} width="110" height="110" viewBox="0 0 110 110"><defs>${PEARL}<filter id="warp" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB"><feTurbulence baseFrequency=".048 .075" numOctaves="4" seed="12" result="grain"/><feDisplacementMap in="SourceGraphic" in2="grain" scale="23" xChannelSelector="R" yChannelSelector="G"/></filter></defs>
    <rect width="110" height="110" fill="url(#gpearl)"/>
    <g filter="url(#warp)">${rep(34, (i) => `<path d="M-20 ${i * 6 - 80}l160 90" stroke="${['#fff8d8', '#8e8dc0', '#76dbc1', '#ffd1d6', '#fffffa'][i % 5]}" stroke-width="${n(1 + rnd() * 8)}" opacity=".68"/>`)}</g>
    <g>${rep(150, () => `<path d="M${n(rnd() * 110)} ${n(rnd() * 110)}l${n(rnd() * 14)} 6 -7 -2Z" fill="${rnd() > 0.4 ? 'white' : '#524c83'}" opacity=".22"/>`)}</g></svg>`,
    110,
    110,
    2,
    true,
  );
  const shell = (extra = '') =>
    `<pattern id="shell" width="110" height="110" patternUnits="userSpaceOnUse"${extra}><image href="${tile}" width="110" height="110"/></pattern>`;

  // 2) 도시를 짓는다
  interface Win {
    b: number;
    r: number;
    x: number;
    y: number;
    twinkle: boolean;
    delay: number;
  }
  let hits = '';
  const wins: Win[] = [];
  let bIndex = 0;
  const building = ([x, y0, w]: number[]) => {
    const y = x! < 218 ? Math.max(y0!, 128) : y0!;
    const h = 163 - y;
    const b = bIndex++;
    const cols = Math.max(1, Math.floor((w! * 0.73) / 5));
    const floors = Math.floor((h - 6) / 6);
    hits += `<rect class="jg-hit" data-b="${b}" x="${x}" y="${y - 8}" width="${w}" height="${h + 8}"/>`;
    for (let i = 0; i < cols * floors; i++) {
      const twinkle = rnd() > 0.82;
      const r = n(rnd());
      wins.push({ b, r, x: x! + 2 + (i % cols) * 5, y: y + 6 + Math.floor(i / cols) * 6, twinkle, delay: n(rnd() * 6) });
    }
    return (
      `<g transform="translate(${x} ${y})" stroke="url(#gpearl)" stroke-width=".7" fill="#101524"><path d="M3 0V-4H${n(w! * 0.66)}V0M0 0H${w}V${h}H0Z"/><path fill="url(#shell)" opacity=".68" d="M${n(w! * 0.74)} 0L${w} 2V${h}H${n(w! * 0.74)}Z"/><path d="M2 3H${n(w! * 0.68)}M4-4V-8"/></g>` +
      rep(
        cols * floors,
        (i) =>
          `<rect x="${x! + 2 + (i % cols) * 5}" y="${y + 6 + Math.floor(i / cols) * 6}" width="3" height="3.7" fill="${rnd() > 0.21 ? 'url(#shell)' : '#ffc89e'}" opacity="${n(rnd() * 0.78 + 0.22)}"/>`,
      )
    );
  };
  const BLOCKS = [[0, 126, 25], [28, 121, 24], [55, 129, 22], [78, 119, 21], [101, 132, 25], [127, 121, 31], [161, 130, 27], [190, 116, 28], [221, 101, 23], [247, 84, 27], [275, 106, 17], [305, 96, 22], [330, 78, 20], [354, 57, 24], [380, 85, 20]];
  const FRONT = [[5, 142, 30], [43, 137, 26], [91, 138, 35], [151, 144, 40], [199, 134, 32], [233, 123, 30], [265, 133, 36], [306, 115, 30], [344, 107, 35], [375, 120, 23]];
  const lights = rep(
    40,
    (i) =>
      `<use href="#star" transform="translate(${n(i < 15 ? 288 + rnd() * 97 : rnd() * 390)} ${n(i < 15 ? rnd() * 105 : 64 + rnd() * 56)}) scale(${n(rnd() * 0.6 + 0.15)})"/>`,
  );
  const blocks = BLOCKS.map(building).join('');
  const front = FRONT.map(building).join('');
  // 종각 뒤로 지나는 다리의 수직 줄은 뺀다
  const cables =
    rep(3, (i) => `<g transform="translate(${69 + i * 138})"><path d="M-2 163V106H2V163Z" fill="url(#shell)"/><circle cy="104" r="1.7" fill="#ff9888"/></g>`) +
    rep(49, (i) => {
      const u = ((i * 8 + 69) % 138) / 138;
      return i * 8 > 84 && i * 8 < 194 ? '' : `<path opacity=".7" d="M${i * 8} ${n(111 + 158 * u * (1 - u))}V162"/>`;
    });
  const arches = rep(8, (i) => `<path transform="translate(${i * 52 - 9})" d="M0 185V168H52V185H49Q26 157 3 185Z" fill="url(#shell)"/>`);
  const glints = rep(180, () => `<rect x="${n(rnd() * 390)}" y="${n(185 + rnd() * 19)}" width="${n(rnd() * 16 + 1)}" height=".9" opacity="${n(rnd() * 0.8 + 0.2)}"/>`);
  const tiles = rep(15, (i) => `M${n(151 + i * 6.3)} 85 L${n(130 + i * 9.3)} 111`);

  // 3) 멈춘 그림 넷을 굽는다: 도시(종각 포함), 달, 종, 열차. 화면 밀도만큼만 굽는다
  const S = Math.min(3, Math.max(2, Math.ceil(window.devicePixelRatio || 1)));
  const [cityUrl, moonUrl, bellUrl, trainUrl, panelUrl] = await Promise.all([
    bake(
      `<svg ${NS} width="390" height="205" viewBox="0 0 390 205"><defs>${PEARL}${shell()}</defs>
      ${blocks}
      <g stroke="url(#gpearl)" stroke-width="1.1" fill="#101327"><path d="M287 148L293 73H290V69H300V73H297L303 148Z"/><path d="M288 59H302L300 68H290ZM287 58H303V60H287ZM293 57V51H297V57Z" fill="#181528"/><path d="M295 51V31M293 45H297M290 64H300M294 80V130" stroke="#171722"/></g>
      ${front}
      <g stroke="url(#gpearl)" stroke-width="1" fill="none"><path d="M-20 167Q33 152 69 111Q138 190 207 111Q271 190 345 111Q372 146 404 155" stroke-width="2"/>${cables}<path d="M0 163H390M0 168H390" stroke-width="2"/>${arches}</g>
      <g fill="url(#shell)">${glints}</g>
      <g transform="translate(-14.1 14.8) scale(0.78)">
        <path d="M154 114 H236 V187 H154 Z" fill="#0b0c12" opacity="0.9"/>
        <path d="M126 106 C150 113 240 113 264 106 L247 89 C226 83 164 83 143 89 Z M150 79 H240 V85 H150 Z M148 113 H242 V118 H148 Z M151 118 H157 V186 H151 Z M233 118 H239 V186 H233 Z M138 186 H252 V190.5 H138 Z" fill="url(#shell)" stroke="#0b0c12" stroke-width="1.4" stroke-linejoin="round"/>
        <path d="${tiles}" stroke="#0b0c12" stroke-width="1.1" fill="none"/>
      </g></svg>`,
      390,
      205,
      S,
    ),
    bake(
      `<svg ${NS} width="108" height="108" viewBox="266 0 108 108"><defs>${PEARL}${shell()}</defs>
      <g fill="none" stroke="url(#gpearl)" stroke-width=".65"><circle cx="320" cy="54" r="44" stroke-dasharray="113 12 25 7 43 15"/><circle cx="320" cy="54" r="49" stroke-dasharray="20 30 3 7 86 14"/></g>
      <circle cx="320" cy="54" r="40" fill="url(#shell)"/></svg>`,
      108,
      108,
      S,
    ),
    bake(
      `<svg ${NS} width="120" height="160" viewBox="0 0 120 160"><defs>${PEARL}${shell(' patternTransform="scale(2.67)"')}<mask id="m">${BELL_ART}</mask></defs>
      <rect width="120" height="160" fill="url(#shell)" mask="url(#m)"/></svg>`,
      45,
      60,
      S,
    ),
    bake(
      `<svg ${NS} width="139" height="13" viewBox="-1 -1 139 13"><defs>${PEARL}${shell()}</defs>
      <g fill="url(#shell)" stroke="#101128" stroke-width=".8"><path d="M0 11V4Q0 0 5 0H128Q134 0 137 11Z"/><path d="M0 8H136" stroke="#9d3e66" stroke-width="1.5"/><g fill="#11182c">${rep(19, (i) => `<rect x="${3 + i * 7}" y="2" width="5" height="${i % 6 === 0 ? 8 : 4}" rx=".8"/>`)}</g></g></svg>`,
      139,
      13,
      S,
    ),
    bake(`<svg ${NS} width="92" height="128" viewBox="0 0 92 128"><defs>${PEARL}${shell()}</defs>${PANEL_ART}</svg>`, 92, 128, S),
  ]);

  // 뒤 건물의 창 가운데 앞 건물이나 종각에 가린 칸은 불빛 층에서 뺀다
  const covers = [...FRONT.map(([x, y, w]) => [x!, x! < 218 ? Math.max(y!, 128) : y!, w!]), [86, 78, 108], [288, 58, 14]];
  const shown = wins.filter(
    (w) => w.b >= BLOCKS.length || !covers.some(([x, y, cw]) => w.x + 3 > x! && w.x < x! + cw! && w.y + 3.7 > y! - 8),
  );
  const winRects = shown
    .map(
      (w) =>
        `<rect class="jg-win${w.twinkle ? ' jg-twinkle' : ''}" data-b="${w.b}" data-r="${w.r}" x="${w.x}" y="${w.y}" width="3" height="3.7" style="animation-delay:-${w.delay}s"/>`,
    )
    .join('');

  const mask = `-webkit-mask-image:url(${cityUrl});mask-image:url(${cityUrl})`;
  // 구운 그림은 그리는 자리에서 바로 푼다(decoding="sync"). 나중에 풀도록 두면 아이폰에서 그림이 빠질 때가 있다
  const html = `<svg class="jg-layer" viewBox="0 0 390 205">${lights}</svg>
<img class="jg-moon" src="${moonUrl}" alt="" decoding="sync">
<img class="jg-layer" src="${cityUrl}" alt="" decoding="sync">
<div class="jg-shine" style="${mask}"><i></i></div>
<div class="jg-shine jg-flash" style="${mask}"><i></i></div>
<svg class="jg-layer" viewBox="0 0 390 205">${winRects}${hits}<rect class="jg-hit" data-bridge="" x="0" y="150" width="390" height="55"/><rect class="jg-hit" data-bell="" x="100" y="100" width="76" height="62"/></svg>
<div class="jg-ripples"><i class="jg-ripple"></i><i class="jg-ripple"></i><i class="jg-ripple"></i></div>
<img class="jg-bell jg-swing" src="${bellUrl}" alt="" decoding="sync">
<img class="jg-train" src="${trainUrl}" alt="" decoding="sync">`;

  const panel = `<img class="jg-panel" src="${panelUrl}" alt="" decoding="sync"><img class="jg-panel-bell jg-swing" src="${bellUrl}" alt="" decoding="sync">`;
  return { defs: PEARL + shell() + STAR, html, panel };
}

let cached: Promise<Scene> | null = null;
/** 그림은 탭마다 한 번만 짓는다 */
export const loadScene = (): Promise<Scene> => (cached ??= build());

/** 불 켜진 창의 비율을 맞춘다. 0이면 모두 꺼지고 1이면 모두 켜진다 */
export function lightUp(root: Element, ratio: number): void {
  root.querySelectorAll<SVGElement>('.jg-win').forEach((w) => w.classList.toggle('jg-on', Number(w.dataset.r) < ratio));
}

/** 클래스를 뗐다 붙여 움직임을 처음부터 다시 튼다 */
export function restart(el: Element, cls: string): void {
  el.classList.remove(cls);
  void el.getBoundingClientRect();
  el.classList.add(cls);
}

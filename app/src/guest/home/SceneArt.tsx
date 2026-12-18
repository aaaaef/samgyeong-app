import { memo, useEffect, useRef, useState } from 'react';
import bell from './art/bell.webp';
import city from './art/city.webp';
import { buildings, windows } from './art/layout.json';
import moon from './art/moon.webp';
import stars from './art/stars.webp';
import train from './art/train.webp';
import { lightUp } from './scene';

/** 창은 건물을 누를 때도 바뀐다. 시각이 바뀔 때만 불 켜진 비율을 다시 맞춘다. */
const Windows = memo(function Windows({ ratio }: { ratio: number }) {
  const layer = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (layer.current) lightUp(layer.current, ratio);
  }, [ratio]);

  return (
    <svg className="jg-layer" viewBox="0 0 390 205" ref={layer}>
      {windows.map(({ b, r, x, y, twinkle, delay }, i) => (
        <rect
          key={i}
          className={twinkle ? 'jg-win jg-twinkle' : 'jg-win'}
          data-b={b}
          data-r={r}
          x={x}
          y={y}
          width="3"
          height="3.7"
          style={{ animationDelay: `-${delay}s` }}
        />
      ))}
      {buildings.map((bounds, i) => (
        <rect key={i} className="jg-hit" data-b={i} {...bounds} />
      ))}
      <rect className="jg-hit" data-bridge="" x="0" y="150" width="390" height="55" />
      <rect className="jg-hit" data-bell="" x="100" y="100" width="76" height="62" />
    </svg>
  );
});

const mask = `url(${city.src})`;

/** 대문·첫 화면·인트로에서 같은 정적 파일을 쓴다. 건물이 뜨기 전에는 창만 켜지지 않게 한다. */
export function SceneArt({ ratio, depth = 0, interactive = false }: {
  ratio: number;
  depth?: number;
  interactive?: boolean;
}) {
  const skyline = useRef<HTMLImageElement>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    // 화면 코드가 붙기 전에 이미 받은 그림도 확인한다.
    if (skyline.current?.naturalWidth) setLoaded(true);
  }, []);

  return (
    <>
      <img className="jg-layer" src={stars.src} alt="" />
      <img className="jg-moon" src={moon.src} alt="" style={{ transform: `translateY(${(20 - 29 * depth).toFixed(1)}%)` }} />
      <img ref={skyline} className="jg-layer" src={city.src} alt="" onLoad={() => setLoaded(true)} />
      {interactive && (
        <div className="jg-shine" style={{ WebkitMaskImage: mask, maskImage: mask }}>
          <i />
          <i className="jg-flash" />
        </div>
      )}
      {loaded && <Windows ratio={ratio} />}
      <div className="jg-ripples">
        <i className="jg-ripple" />
        <i className="jg-ripple" />
        <i className="jg-ripple" />
      </div>
      <img className="jg-bell jg-swing" src={bell.src} alt="" />
      <img className="jg-train" src={train.src} alt="" />
    </>
  );
}

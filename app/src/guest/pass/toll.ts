/** 종소리와 진동. 파일을 받지 않고 기기에서 만들어, 통신이 없어도 난다 */

/** [진동수 배율, 크기, 줄어드는 시간(초)]. 작은 스피커에서도 들리게 높은 음을 섞는다 */
const PARTIALS = [
  [1, 1, 2.6],
  [2.02, 0.7, 1.9],
  [2.74, 0.5, 1.5],
  [4.1, 0.35, 0.9],
  [5.43, 0.25, 0.6],
] as const;
const BASE_HZ = 233;
const STRIKES_S = [0, 1.5, 3];
const LENGTH_S = 6;
const VIBRATION_MS = [700, 800, 700, 800, 1200];

let ctx: AudioContext | null = null;
let sound: AudioBuffer | null = null;

function render(audio: AudioContext): AudioBuffer {
  const rate = audio.sampleRate;
  const buffer = audio.createBuffer(1, rate * LENGTH_S, rate);
  const out = buffer.getChannelData(0);
  for (const at of STRIKES_S) {
    const from = Math.round(at * rate);
    for (const [ratio, size, fade] of PARTIALS) {
      const w = 2 * Math.PI * BASE_HZ * ratio;
      for (let i = from; i < out.length; i++) {
        const t = (i - from) / rate;
        out[i]! += 0.22 * size * Math.min(1, t * 200) * Math.exp(-t / (fade / 2.5)) * Math.sin(w * t);
      }
    }
  }
  return buffer;
}

export const soundReady = (): boolean => ctx?.state === 'running';

/** 누르는 순간에 불러야 한다. 브라우저는 사용자가 누르기 전에는 소리를 막는다 */
export async function unlockSound(): Promise<boolean> {
  try {
    ctx ??= new AudioContext();
    sound ??= render(ctx);
    // 막혀 있으면 resume이 끝나지 않는 브라우저가 있다
    await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 500))]);
  } catch {
    // 소리를 낼 수 없는 기기에서도 화면과 진동은 된다
  }
  return soundReady();
}

/** 한 번 울린다. 막힌 소리는 내지 않는다. 쌓아 두면 나중에 엉뚱한 때 난다 */
export async function toll(): Promise<void> {
  // 누른 적이 없는 화면에서 부르면 브라우저가 막고 콘솔에 오류를 남긴다
  if (navigator.userActivation?.hasBeenActive !== false) navigator.vibrate?.(VIBRATION_MS);
  if (!(await unlockSound()) || !ctx || !sound) return;
  const source = ctx.createBufferSource();
  source.buffer = sound;
  source.connect(ctx.destination);
  source.start();
}

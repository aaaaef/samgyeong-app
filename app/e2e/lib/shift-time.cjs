// 시험용 서버의 시계를 옮긴다. node --require로 앱보다 먼저 불러온다. 앱 코드는 바꾸지 않는다.
const offset = Number(process.env.E2E_CLOCK_OFFSET_MS ?? 0);
if (offset) {
  const Real = Date;
  globalThis.Date = class Date extends Real {
    constructor(...args) {
      if (args.length) super(...args);
      else super(Real.now() + offset);
    }
    static now() {
      return Real.now() + offset;
    }
  };
  // Next가 Date를 한 번 더 감싸면서 자기 것만 옮긴다. 물려받은 함수도 직접 붙여 둔다
  for (const name of ['parse', 'UTC']) {
    Object.defineProperty(globalThis.Date, name, { value: Real[name], writable: true, configurable: true });
  }
}

// E3에서 앱 서버를 띄울 때 Node의 --import로 먼저 읽힌다. 앱 코드는 고치지 않는다.
// 앱에는 DB 연결 수 설정이 없으므로(pg 기본값 10) 여기서 pg의 Pool을 감싸 연결 수만 바꾼다.
// 연결에 서버 이름을 붙여 pg_stat_activity에서 서버별로 셀 수 있게 한다.
import { createRequire } from 'node:module';
import { join } from 'node:path';

const max = Number(process.env.E3_POOL_MAX);
if (Number.isInteger(max) && max > 0) {
  const pg = createRequire(join(process.cwd(), 'package.json'))('pg');
  const Base = pg.Pool;
  pg.Pool = class extends Base {
    constructor(options = {}) {
      super({ ...options, max, application_name: process.env.E3_APP_NAME ?? 'e3-app' });
    }
  };
}

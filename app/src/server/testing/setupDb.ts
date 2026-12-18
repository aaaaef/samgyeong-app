import { Client } from 'pg';
import type { TestProject } from 'vitest/node';
// @ts-expect-error 타입 선언이 없는 스크립트다
import { initDb } from '../../../db/init.mjs';

export default async function setup(project: TestProject): Promise<void> {
  const url = new URL(project.config.env.DATABASE_URL as string);
  const name = url.pathname.slice(1);
  // 아래에서 표를 지우므로 검사용 DB가 아니면 멈춘다
  if (!/^\w+_test$/.test(name)) throw new Error(`검사용 DB가 아니다: ${name}`);

  const admin = new URL(url);
  admin.pathname = '/postgres';
  await withClient(admin.href, async (client) => {
    const found = await client.query('select 1 from pg_database where datname = $1', [name]);
    if (found.rowCount === 0) await client.query(`create database "${name}"`);
  });
  await withClient(url.href, (client) =>
    client.query('drop table if exists passes, return_records, qr_events, report_rollup, bell_pushes'),
  );
  await initDb(url.href);
}

async function withClient(url: string, run: (client: Client) => Promise<unknown>): Promise<void> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

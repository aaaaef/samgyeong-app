import type { Metadata } from 'next';
import { cache } from 'react';
import { hubName, memberLabels } from '@/contract/places';
import { formatMin } from '@/core';
import { PassScreen } from '@/guest/pass/PassScreen';
import { findPass } from '@/server/passes';

type Props = { params: Promise<{ token: string }> };

// 만료를 실제 시각으로 확인해야 하므로 빌드할 때 굳히지 않는다
export const dynamic = 'force-dynamic';
const lookup = cache(findPass);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await lookup((await params).token);
  // 링크를 아는 사람만 보는 화면이다
  const robots = { index: false, follow: false };
  if (found.status !== 'ok') return { title: '통행첩', robots };

  const { pass } = found;
  const leave = formatMin(pass.groupLeaveMin);
  const title = `${hubName(pass.hub)}, ${leave.nextDay ? '다음 날 ' : ''}${leave.text}에 첫 종이 울려요`;
  const description = memberLabels(pass.members.map((m) => m.station)).join(' · ');
  return { title: { absolute: title }, description, robots, openGraph: { title, description } };
}

export default async function Page({ params }: Props) {
  const { token } = await params;
  return <PassScreen token={token} initial={await lookup(token)} />;
}

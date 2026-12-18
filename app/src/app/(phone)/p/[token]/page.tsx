import type { Metadata } from 'next';
import { cache } from 'react';
import { hubName, memberLabels } from '@/contract/places';
import { formatMin } from '@/core';
import { PassScreen } from '@/guest/pass/PassScreen';
import { pushPublicKey } from '@/server/bellPush';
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
  // 알림 종(F13)의 공개 키. 설정이 없으면 null이고 화면은 알림과 관련된 요청을 보내지 않는다
  return <PassScreen token={token} initial={await lookup(token)} pushKey={pushPublicKey()} />;
}

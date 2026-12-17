import type { Metadata } from 'next';
import { KonkukReport } from '@/report/KonkukReport';

export const metadata: Metadata = { title: '건대 상권 막차 리포트' };

export default function Page() {
  return <KonkukReport />;
}

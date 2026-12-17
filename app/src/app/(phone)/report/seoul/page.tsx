import type { Metadata } from 'next';
import { SeoulReport } from '@/report/SeoulReport';

export const metadata: Metadata = { title: '서울시 막차 리포트' };

export default function Page() {
  return <SeoulReport />;
}

import type { Metadata } from 'next';
import { AboutScreen } from '@/report/AboutScreen';

export const metadata: Metadata = { title: '자료 출처와 계산 방법' };

export default function Page() {
  return <AboutScreen />;
}

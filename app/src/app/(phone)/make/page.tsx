import type { Metadata } from 'next';
import { Suspense } from 'react';
import { MakeScreen } from '@/guest/make/MakeScreen';

export const metadata: Metadata = { title: '통행첩 만들기' };

export default function Page() {
  return (
    <Suspense>
      <MakeScreen />
    </Suspense>
  );
}

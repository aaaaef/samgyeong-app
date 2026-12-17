import type { Metadata } from 'next';
import { Suspense } from 'react';
import { findShop, SHOPS } from '@/contract/places';
import { ShopScreen } from '@/shop/ShopScreen';

type Props = { params: Promise<{ shopId: string }> };

export const generateStaticParams = () => SHOPS.map((s) => ({ shopId: s.id }));

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: findShop((await params).shopId)?.name ?? '가게 고르기' };
}

// 없는 가게도 이 화면에서 다시 고르게 안내한다 (명세 S4의 5번)
export default async function Page({ params }: Props) {
  return (
    <Suspense>
      <ShopScreen shopId={(await params).shopId} />
    </Suspense>
  );
}

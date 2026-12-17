import type { Metadata } from 'next';
import { SHOPS } from '@/contract/places';
import { AboutLink } from '@/shared/AboutLink';
import { QrPlate } from '@/shop/QrPlate';

export const metadata: Metadata = { title: 'QR 패' };
export const generateStaticParams = () => SHOPS.map((s) => ({ shopId: s.id }));

/** S5. 인쇄 화면이라 휴대폰 틀을 쓰지 않는다 */
export default async function Page({ params }: { params: Promise<{ shopId: string }> }) {
  return (
    <>
      <main>
        <QrPlate shopId={(await params).shopId} />
      </main>
      <div className="no-print">
        <AboutLink />
      </div>
    </>
  );
}

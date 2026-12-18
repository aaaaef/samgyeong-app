'use client';

import { shopHref } from '@/contract/links';
import { findShop, hubName } from '@/contract/places';
import { BellIcon } from '@/guest/BellIcon';
import { QrCode } from '@/shared/QrCode';
import { usePublicBaseUrl } from '@/shared/usePublicBaseUrl';
import styles from './plate.module.css';

/** S5 QR 패. A5 세로 한 장으로 인쇄한다 */
export function QrPlate({ shopId }: { shopId: string }) {
  const base = usePublicBaseUrl();
  const shop = findShop(shopId);
  if (!shop) return <h1 className={styles.missing}>없는 가게예요</h1>;

  const url = base ? `${base}${shopHref(shop.id)}` : '';
  return (
    <div className={styles.page}>
      {base === null && (
        <p className={`${styles.warning} no-print`} role="alert" data-testid="plate-warning">
          다른 휴대폰에서 열리지 않는 주소라 QR을 만들지 않았어요. PUBLIC_BASE_URL에 배포 주소를 넣고
          다시 빌드해 주세요.
        </p>
      )}
      <div className={styles.frame}>
        <article className={styles.plate} data-testid="qr-plate" data-url={url}>
          <div className={styles.border}>
            <BellIcon className={styles.bell} />
            <h1>{shop.name}</h1>
            <p className={styles.walk}>
              {hubName(shop.hub)}역까지 걸어서 {shop.walkMin}분
            </p>
            <div className={styles.qr}>
              {url && <QrCode value={url} size={300} label={`${shop.name} QR`} />}
            </div>
            <p className={styles.slogan}>막차까지 안심하고 머무세요</p>
            <span className={styles.vert} aria-hidden="true" lang="zh-Hant">
              人定鐘
            </span>
            <span className={styles.stamp} aria-hidden="true" lang="zh-Hant">
              鐘
            </span>
          </div>
        </article>
      </div>
    </div>
  );
}

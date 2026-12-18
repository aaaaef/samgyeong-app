'use client';

import Link from 'next/link';
import { useEffect } from 'react';
import { useDemoMode } from '@/contract/clock';
import { KONKUK_REPORT_HREF, SEOUL_REPORT_HREF, shopPreviewHref } from '@/contract/links';
import { startDemoEmpty } from '@/contract/party';
import { CityScene, useScene } from '@/guest/home/CityScene';
import { Logo } from '@/shared/Logo';
import styles from './start.module.css';

/** 대문에서는 그림이 눌리지 않는다. 화면을 덮는 링크가 먼저 받는다 */
const still = () => {};

/**
 * 대문 (명세 '대문'). 손님, 점주, 서울시가 들어오는 문을 나눈다.
 * 화면 아무 곳이나 누르면 S1로 간다: '화면을 누르면 시작해요' 링크 하나가 화면을 덮는다.
 * 아래의 작은 버튼 셋은 그 위에서 따로 눌린다.
 * 시연 모드에서 대문으로 처음 들어온 탭은 예시 일행 없이 빈 S1에서 시작한다.
 */
export function StartScreen() {
  const scene = useScene();
  const demo = useDemoMode();
  useEffect(() => {
    if (demo) startDemoEmpty();
  }, [demo]);
  return (
    <div className={styles.gate}>
      <h1 className={styles.name}>
        <Logo />
        <span className={styles.hidden}>삼경</span>
        <span lang="zh-Hant">三更</span>
      </h1>
      <p className={styles.line}>막차 전까지, 가장 오래 함께</p>
      <div className={styles.city}>
        <CityScene scene={scene} depth={0} onBell={still} />
      </div>
      <Link href="/" className={styles.enter} data-testid="start-enter">
        화면을 누르면 시작해요
      </Link>
      <nav className={styles.doors} aria-label="가게에 있는 손님, 점주, 서울시가 보는 화면">
        <Link href={shopPreviewHref('konkuk-a')} className={`${styles.door} ${styles.wide}`} data-testid="start-shop">
          <span className={styles.who}>가게에 있다면</span>
          <span className={styles.hidden}> · </span>
          <span>테이블 QR 체험 (시연용)</span>
        </Link>
        <Link href={KONKUK_REPORT_HREF} className={styles.door} data-testid="start-owner">
          <span className={styles.who}>점주용</span>
          <span className={styles.hidden}> · </span>
          <span>건대 상권 리포트</span>
        </Link>
        <Link href={SEOUL_REPORT_HREF} className={styles.door} data-testid="start-city">
          <span className={styles.who}>서울시용</span>
          <span className={styles.hidden}> · </span>
          <span>서울 리포트</span>
        </Link>
      </nav>
    </div>
  );
}

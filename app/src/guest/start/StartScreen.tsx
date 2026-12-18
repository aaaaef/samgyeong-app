'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { KONKUK_REPORT_HREF, SEOUL_REPORT_HREF, START_HREF } from '@/contract/links';
import { CityScene, useScene } from '@/guest/home/CityScene';
import home from '@/guest/home/home.module.css';
import { Intro, shouldPlayIntro } from '@/guest/home/Intro';
import { Logo } from '@/shared/Logo';
import styles from './start.module.css';

/** 대문에서는 그림이 눌리지 않는다. 화면을 덮는 링크가 먼저 받는다 */
const still = () => {};

/**
 * 대문 (명세 '대문'). 손님, 점주, 서울시가 들어오는 문을 나눈다.
 * 화면 아무 곳이나 누르면 S1로 간다: '화면을 누르면 시작해요' 링크 하나가 화면을 덮는다.
 * 아래의 작은 버튼 둘은 그 위에서 따로 눌린다.
 * 탭에서 대문을 처음 열면 S1의 인트로를 한 번 튼다. 인트로는 누르기를 막지 않는다.
 */
export function StartScreen() {
  const scene = useScene();
  const [intro, setIntro] = useState(false);
  useEffect(() => {
    if (shouldPlayIntro(START_HREF)) setIntro(true);
  }, []);
  return (
    <div className={styles.gate}>
      {/* 인트로의 종 흔들림은 S1의 .home 아래에서만 돈다. 자리를 차지하지 않는 틀로 감싼다 */}
      {intro && (
        <div className={`${home.home} ${styles.introHost}`}>
          <Intro scene={scene} onDone={() => setIntro(false)} />
        </div>
      )}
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
      <nav className={styles.doors} aria-label="점주와 서울시가 보는 화면">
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

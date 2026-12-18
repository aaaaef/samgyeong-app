'use client';

import { useEffect } from 'react';
import { passHref } from '@/contract/links';
import { KEYS, readStore } from '@/contract/storage';
import { parseBell } from '@/guest/pass/bellStore';

/**
 * 알림을 눌렀는데 열려 있는 통행첩이 없을 때 여는 곳 (명세 B1-1).
 * 기기에 켜 둔 종의 통행첩으로 옮긴다. 어느 통행첩인지는 기기만 안다. 서버로 보내지 않는다.
 */
export default function BellPage() {
  useEffect(() => {
    const token = parseBell(readStore('local', KEYS.bell)).bell?.token;
    window.location.replace(token ? passHref(token) : '/');
  }, []);
  return null;
}

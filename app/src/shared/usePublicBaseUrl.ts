'use client';

import { useSyncExternalStore } from 'react';
import { usableBaseUrl } from './publicUrl';

/** PUBLIC_BASE_URL. 빌드할 때 <html>에 적어 둔 값을 읽는다. 첫 그리기에서는 undefined */
export const usePublicBaseUrl = (): string | null | undefined =>
  useSyncExternalStore<string | null | undefined>(
    () => () => {},
    () => usableBaseUrl(document.documentElement.dataset.publicBaseUrl),
    () => undefined,
  );

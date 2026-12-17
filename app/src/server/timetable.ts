import type { Timetable } from '@/contract/types';
import table from '../../public/data/timetable.v1.json';

/** 화면이 읽는 것과 같은 막차표. 빌드할 때 서버 코드에 들어간다 */
export const TIMETABLE = table as Timetable;

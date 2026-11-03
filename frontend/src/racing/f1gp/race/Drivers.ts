import { urlWith } from '../config';

/**
 * 선수 = 동글서울 주민 (실제 F1 선수 이름 · 번호를 쓰지 않음), two per team in the order of the livery's race
 * numbers (driver 0 / 1 of a team). The player picks one in the menu; the
 * other drives the team-mate's car. Remembered in the browser; `?driver=1` wins.
 */
export interface Driver {
  name: string;
  /** Korean spelling for the menu. */
  ko: string;
  /** Timing-tower code. */
  code: string;
  number: number;
}

const d = (name: string, ko: string, code: string, number: number): Driver => ({ name, ko, code, number });

export const DRIVERS: Record<string, [Driver, Driver]> = {
  'f1-ferrari': [d('Burung', '부릉', 'BRG', 2), d('Dotori', '도토리', 'DTR', 3)],
  'f1-mercedes': [d('Cheombeong', '첨벙', 'CHB', 4), d('Kkosuni', '꼬순이', 'KSN', 5)],
  'f1-redbull': [d('Somi', '솜이', 'SOM', 6), d('Moka', '모카', 'MOK', 7)],
  'f1-mclaren': [d('Golki', '골키', 'GOL', 8), d('Gomdol', '곰돌', 'GMD', 9)],
  'f1-aston': [d('Haneul', '하늘', 'HAN', 10), d('Piyung', '피융', 'PIY', 11)],
  'f1-alpine': [d('Nuri', '사육사 누리', 'NUR', 12), d('Remi', '레미', 'REM', 13)],
  'f1-williams': [d('Byeoli', '안내원 별이', 'BYL', 14), d('Samba', '삼바', 'SAM', 15)],
  'f1-racingbulls': [d('Chalkak', '찰칵', 'CHK', 16), d('Tangtang', '탕탕', 'TNG', 17)],
  'f1-haas': [d('Homerun', '홈런', 'HMR', 18), d('Yuna', '연습생 유나', 'YUN', 19)],
  'f1-audi': [d('Cheori', '공장장 철이', 'CHL', 20), d('Saessak', '새싹', 'SSK', 21)],
};

/** Driver `index` (0 / 1) of a team, or null for a car without a real line-up. */
export function driverOf(carId: string, index: number): Driver | null {
  return DRIVERS[carId]?.[index % 2] ?? null;
}

export function readDriverIndex(): number {
  const fromUrl = new URLSearchParams(window.location.search).get('driver');
  let stored: string | null = null;
  try {
    stored = localStorage.getItem('driver');
  } catch {
    /* storage blocked */
  }
  return (fromUrl ?? stored) === '1' ? 1 : 0;
}

export function saveDriverIndex(index: number): void {
  try {
    localStorage.setItem('driver', String(index));
  } catch {
    /* the URL still carries it */
  }
  history.replaceState(null, '', urlWith({ driver: String(index) }));
}

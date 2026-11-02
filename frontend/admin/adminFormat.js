// 관리자 화면 공통 표시 도우미 (시각 · 냥 · 오류 글 · 장소 이름)

export const when = (iso) => (iso ? new Date(iso).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');
export const bellValue = (n) => {
  try { return BigInt(n ?? 0); } catch { return 0n; }
};
export const bell = (n) => `${bellValue(n).toLocaleString('ko-KR')}냥`;
export const why = (e) => e?.message || '요청에 실패했어요';
export const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : '-');

export const PLACE_LABEL = { world: '섬 바깥', boat: '배', train: '기차', tour: '관광', shop: '가게', space: '내 공간', mini: '미니게임', race: '레이스' };
export const placeName = (p) => {
  if (!p) return '-';
  const [kind, ...rest] = p.split(':');
  return `${PLACE_LABEL[kind] || kind}${rest.length ? ` · ${rest.join(':')}` : ''}`;
};
export const END_LABEL = { CLOSE: '직접 나감', TIMEOUT: '연결 끊김', KICK: '내보내짐', RECONCILED: '정리됨', SERVER_STOP: '서버 꺼짐' };
export const minutesSince = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

// 배포 빌드가 구워 둔 파일 받기 (vite.config.js bake 플러그인 · groundKinds.js · roseGarden.js)
//  gzip 이면 브라우저 DecompressionStream 으로 풂 · 서버가 gzip 을 벗겨서 줄 수도 있음 (Content-Encoding) → gzip 머리(1f 8b)가 있을 때만
//  못 받으면(개발 서버 · 주소 없음 · 네트워크 실패) null → 쓰는 쪽이 그 자리에서 계산
export async function fetchBaked(url) {
  if (!url || typeof DecompressionStream === 'undefined' || typeof fetch === 'undefined') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const raw = new Uint8Array(await res.arrayBuffer());
    return raw[0] === 0x1f && raw[1] === 0x8b ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) : raw;
  } catch { return null; }
}

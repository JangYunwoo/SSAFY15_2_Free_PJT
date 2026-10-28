// ============================================================
//  재배포 뒤 지워진 청크 복구
//  - 열어 둔 화면은 예전 빌드의 파일 이름(해시)을 기억한다. 그 사이 서버가 새로 배포되면
//    동적 import(손 인식 · 음성 등)가 이미 지워진 파일을 찾다 "Failed to fetch dynamically imported module" 로 실패한다
//  - Vite 가 그때 window 에 'vite:preloadError' 를 보낸다 → 페이지를 한 번 새로 고쳐 새 빌드를 받는다
//  - 새로 고쳐도 또 실패하면(서버 문제) 반복하지 않도록 RELOAD_GAP 안에서는 한 번만
// ============================================================
export const RELOAD_KEY = 'seoulisland.chunkReloadAt';
export const RELOAD_GAP = 60_000;
const ENTRY_ASSET = /\/assets\/main-[A-Za-z0-9_-]+\.js$/;

function assetPath(src, base) {
  try { return new URL(src, base).pathname; } catch { return ''; }
}

export function entryAssetFromHtml(html, base) {
  const src = String(html).match(/<script\b[^>]*\bsrc=["']([^"']*\/assets\/main-[^"']+\.js)["']/i)?.[1];
  return src ? assetPath(src, base) : '';
}

export async function reloadIfStaleBuild(win = window, {
  doc = win.document,
  fetcher = (...args) => win.fetch(...args),
  now = () => Date.now(),
} = {}) {
  const current = [...(doc?.scripts || [])]
    .map((script) => assetPath(script.src, win.location.href))
    .find((path) => ENTRY_ASSET.test(path));
  if (!current) return false;
  try {
    const response = await fetcher(`/?_build_check=${now()}`, {
      cache: 'no-store', credentials: 'same-origin', headers: { 'Cache-Control': 'no-cache' },
    });
    if (!response.ok) return false;
    const live = entryAssetFromHtml(await response.text(), win.location.href);
    if (!live || live === current) return false;
    win.location.reload();
    return true;
  } catch { return false; }
}

export function installChunkReload(win = window, { storage = win.sessionStorage, now = () => Date.now() } = {}) {
  const onError = (event) => {
    // 새로 고친 시각을 남길 수 없으면(저장 막힘) 새로 고치지 않음: 서버가 계속 실패할 때 끝없이 새로 고치지 않게
    try {
      const last = Number(storage.getItem(RELOAD_KEY)) || 0;
      if (last && now() - last < RELOAD_GAP) return; // 방금 새로 고쳤는데 또 실패: 원래 오류를 그대로 보여 줌
      storage.setItem(RELOAD_KEY, String(now()));
    } catch { return; }
    event.preventDefault(); // 오류를 던지지 않고 새 빌드로
    win.location.reload();
  };
  win.addEventListener('vite:preloadError', onError);
  return () => win.removeEventListener('vite:preloadError', onError);
}

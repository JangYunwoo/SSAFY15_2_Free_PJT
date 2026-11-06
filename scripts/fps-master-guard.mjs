import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const bridge = 'backend/src/main/java/com/ssafy/seoulisland/survival/BattleFpsBridge.java';
const runGit = args => {
  try { return execFileSync('git', args, { encoding:'utf8', stdio:['ignore','pipe','ignore'] }).trim(); }
  catch { throw new Error('FPS master gate could not verify the Git tree or fetch master.'); }
};

export function checkFpsMasterPromotion({env=process.env,git=runGit}={}) {
  if (env.CI_PIPELINE_SOURCE !== 'merge_request_event' || env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME !== 'master') return 'not-master-mr';
  if (!git(['ls-tree','HEAD','--',bridge])) return 'no-fps-in-source';
  git(['fetch','--quiet','--no-tags','--depth=1','origin','master']);
  if (git(['ls-tree','FETCH_HEAD','--',bridge])) return 'fps-already-in-master';
  throw new Error('FPS 첫 운영 승격 차단: 운영 FPS 워커, 공개 SSE와 Java 사설 브리지의 실제 연동을 검증한 뒤 별도 운영 배포 변경으로 이 게이트를 대체하세요.');
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try { console.log(`FPS master gate: ${checkFpsMasterPromotion()}`); }
  catch (error) { console.error(error.message); process.exitCode=1; }
}

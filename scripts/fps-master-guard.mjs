import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const bridge = 'backend/src/main/java/com/ssafy/seoulisland/survival/BattleFpsBridge.java';
const productionContract = [
  'deploy/roles/ec2/seoulisland-deploy.sh',
  'deploy/roles/ec2/seoulisland-fps-activate.sh',
  'deploy/roles/ec2/seoulisland-fps-nginx.conf',
];
const runGit = args => {
  try { return execFileSync('git', args, { encoding:'utf8', stdio:['ignore','pipe','ignore'] }).trim(); }
  catch { throw new Error('FPS master gate could not verify the Git tree or fetch master.'); }
};

export function checkFpsMasterPromotion({env=process.env,git=runGit}={}) {
  if (env.CI_PIPELINE_SOURCE !== 'merge_request_event' || env.CI_MERGE_REQUEST_TARGET_BRANCH_NAME !== 'master') return 'not-master-mr';
  if (!git(['ls-tree','HEAD','--',bridge])) return 'no-fps-in-source';
  git(['fetch','--quiet','--no-tags','--depth=1','origin','master']);
  if (git(['ls-tree','FETCH_HEAD','--',bridge])) return 'fps-already-in-master';
  const missing = productionContract.filter(path => !git(['ls-tree','HEAD','--',path]));
  if (missing.length) throw new Error(`FPS production deployment is incomplete: ${missing.join(', ')}`);
  const deployer = git(['show',`HEAD:${productionContract[0]}`]);
  const activator = git(['show',`HEAD:${productionContract[1]}`]);
  const nginx = git(['show',`HEAD:${productionContract[2]}`]);
  const checks = [
    [deployer.includes('seoulisland-fps-activate.sh'), 'deployer does not activate the FPS worker'],
    [activator.includes('FPS_BRIDGE_SECRET'), 'worker and Java bridge do not share a secret'],
    [activator.includes('/fps-api/health'), 'worker activation has no health gate'],
    [activator.includes('nginx -t'), 'nginx configuration is not validated'],
    [nginx.includes('proxy_buffering off'), 'public SSE proxy buffering is not disabled'],
  ];
  const failed = checks.filter(([ok]) => !ok).map(([,message]) => message);
  if (failed.length) throw new Error(`FPS production deployment is incomplete: ${failed.join('; ')}`);
  return 'fps-production-deployment-present';
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try { console.log(`FPS master gate: ${checkFpsMasterPromotion()}`); }
  catch (error) { console.error(error.message); process.exitCode=1; }
}

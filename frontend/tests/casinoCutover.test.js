import assert from 'node:assert/strict';
import { describe, test as nodeTest } from 'node:test';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../../deploy/roles/ec2/casino-cutover.sh', import.meta.url));
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash';
const retryOnly = process.env.CASINO_CUTOVER_RETRY_ONLY === '1';
const fake = String.raw`
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
const [tool,...args]=process.argv.slice(2), root=process.env.MOCK_ROOT;
const state=JSON.parse(fs.readFileSync(path.join(root,'state.json'),'utf8'));
const releases=process.env.CASINO_RELEASES.replaceAll('\\','/');
const log=(x)=>fs.appendFileSync(path.join(root,'events'),x+'\n');
const save=()=>fs.writeFileSync(path.join(root,'state.json'),JSON.stringify(state));
const flag=(x)=>fs.existsSync(path.join(root,x));
if(tool==='id'){ console.log('0'); }
else if(tool==='sudo'){
 const c=args.indexOf('--'); const run=args.slice(c+1);
 const child=run[0]==='git'?'git':'deployer';
 const r=spawnSync(process.execPath,[path.join(root,'fake.mjs'),child,...run.slice(1)],{env:process.env,stdio:'inherit'}); process.exit(r.status??1);
}
else if(tool==='git'){
 const a=args.slice(2);
 if(a[0]==='fetch') log('fetch');
 else if(a[0]==='rev-parse') console.log(flag('OLD_COMMIT')?'1111111':'abcdef0');
 else if(a[0]==='merge-base' && flag('OLD_COMMIT')) process.exit(1);
 else if(a[0]==='cat-file' && flag('MISSING_MIGRATION') && a.at(-1).startsWith('abcdef0:')) process.exit(1);
}
else if(tool==='docker'){
 if(args[0]==='ps') console.log(Object.keys(state.containers).join('\n'));
 else if(args[0]==='inspect'){
  if(flag('FAIL_INSPECT')) process.exit(1);
  const format=args[2], ids=args.slice(3);
  for(const id of ids){
   const c=state.containers[id]; if(!c)process.exit(1);
   if(format.includes('.Id'))console.log(id+'|/'+c.name+'|'+c.role+'|'+c.mount+' |'+c.running+'|false');
   else if(format.includes('.Name'))console.log('/'+c.name+'|'+c.role+'|'+c.mount+' |'+c.running);
   else if(format.includes('.Restarting'))console.log(c.running+' false');
   else console.log(String(c.running));
  }
 } else if(args[0]==='update'){
  for(const id of args.slice(1).filter(x=>state.containers[x])){state.containers[id].restart='no';log('disable:'+id);}save();
 } else if(args[0]==='stop'){
  for(const id of args.slice(1).filter(x=>state.containers[x])){state.containers[id].running=false;log('stop:'+id);}save();
 }
}
else if(tool==='systemctl'){
 if(args[0]==='list-units')for(const [name,status] of Object.entries(state.units))console.log(name+' loaded '+status+' mock');
 else if(args[0]==='stop'){state.units[args[1]]='inactive';log('stop-unit:'+args[1]);save();}
 else if(args[0]==='show'){
  const name=args.at(-1);console.log(state.units[name]??'inactive');
 }
}
else if(tool==='backup'){
 log('backup');if(flag('FAIL_BACKUP'))process.exit(1);
 fs.writeFileSync(path.join(root,'golden.dump'),'pre-migration');console.log(path.join(root,'golden.dump'));
}
else if(tool==='deployer'){
 if(flag('REUSE_SKIP') && state.runs){log('deploy:reuse-skip');process.exit(0);}
 log('deploy:migrate');state.runs=(state.runs??0)+1;
 const tag='20261101-000000-abcdef0';
 fs.writeFileSync(path.join(releases,'CURRENT'),tag);
 fs.writeFileSync(path.join(releases,'backend',tag+'.jar'),'new binary');
 fs.rmSync(path.join(releases,'backend','old.jar'),{force:true});
 fs.rmSync(path.join(releases,'db','old.dump'),{force:true});
 for(const role of ['main','arena','racing']){
  const id='new-'+role+'-'+state.runs;
  state.containers[id]={name:'seoulisland-'+(role==='main'?'backend':role)+'-green',role,mount:releases+'/backend/'+tag+'.jar',running:true,restart:'unless-stopped'};
  if(flag('WRONG_JAR'))state.containers[id].mount=releases+'/backend/old.jar';
 }
 if(flag('RESURRECT_OLD'))state.containers.oldmain.running=true;
 if(flag('ROLE_PENDING'))state.units['seoulisland-roles-new.service']='active';
 if(flag('ROLE_FAILED'))state.units['seoulisland-roles-new.service']='failed';
 save();if(flag('FAIL_DEPLOY'))process.exit(1);
}
else if(tool==='activate-main' || tool==='activate-role'){
 const role=tool==='activate-main'?'main':args[0];
 log('activate:'+role);
 if(flag('FAIL_ACTIVATE'))process.exit(1);
 const tag=fs.readFileSync(path.join(releases,'CURRENT'),'utf8').trim();
 state.serial=(state.serial??0)+1;
 state.containers['resumed-'+role+'-'+state.serial]={name:'seoulisland-'+(role==='main'?'backend':role)+'-green',role,mount:releases+'/backend/'+tag+'.jar',running:true,restart:'unless-stopped'};
 save();
}
`;

function fixture(flags = []) {
  const root = mkdtempSync(join(tmpdir(), 'casino-cutover-'));
  const releases = join(root, 'releases').replaceAll('\\', '/');
  const bin = join(root, 'bin');
  mkdirSync(bin); mkdirSync(join(releases, 'backend'), { recursive: true }); mkdirSync(join(releases, 'db'));
  writeFileSync(join(releases, 'backend', 'old.jar'), 'old binary');
  writeFileSync(join(releases, 'db', 'old.dump'), 'old snapshot');
  writeFileSync(join(root, 'roles.conf'), 'roles enabled');
  const containers = {
    oldmain: { name: 'seoulisland-backend-blue', role: '', mount: releases + '/backend/old.jar', running: true },
    oldarena: { name: 'seoulisland-arena-blue', role: 'arena', mount: releases + '/backend/old.jar', running: true },
    oldracing: { name: 'seoulisland-racing-blue', role: 'racing', mount: releases + '/backend/old.jar', running: true },
    legacy: { name: 'unlabelled-app', role: '', mount: releases + '/backend/old.jar', running: true },
    postgres: { name: 'backend-postgres-1', role: '', mount: '/var/lib/postgresql/data', running: true },
    laya: { name: 'laya-backend', role: '', mount: '/srv/laya/app.jar', running: true },
  };
  writeFileSync(join(root, 'state.json'), JSON.stringify({ containers, units: { 'seoulisland-roles-old.service': 'active' } }));
  writeFileSync(join(root, 'events'), '');
  writeFileSync(join(root, 'fake.mjs'), fake);
  for (const tool of ['id', 'sudo', 'git', 'docker', 'systemctl', 'backup', 'deployer', 'activate-main', 'activate-role']) {
    writeFileSync(join(bin, tool), '#!/usr/bin/env bash\nexec node "$MOCK_ROOT/fake.mjs" ' + tool + ' "$@"\n', { mode: 0o755 });
  }
  for (const name of flags) writeFileSync(join(root, name), '');
  const env = { ...process.env, MOCK_ROOT: root, MOCK_BIN: bin, CUTOVER_SCRIPT: script,
    CASINO_DEPLOY_REPO: root, CASINO_RELEASES: releases, CASINO_CUTOVER_STATE_DIR: join(releases, 'casino-chip-cutover'), CASINO_ROLES_CONF: join(root, 'roles.conf'),
    CASINO_DEPLOYER: join(bin, 'deployer'), CASINO_DB_BACKUP: join(bin, 'backup'),
    CASINO_ACTIVATE_MAIN: join(bin, 'activate-main'), CASINO_ACTIVATE_ROLE: join(bin, 'activate-role'),
    CASINO_CUTOVER_WAIT_SECONDS: '1', CI_COMMIT_SHA: 'abcdef0123456789abcdef0123456789abcdef01', SUDO_USER: 'runner' };
  const run = () => new Promise((resolve, reject) => {
    const child = spawn(bash, ['-c', 'if command -v cygpath >/dev/null; then export PATH="$(cygpath -u "$MOCK_BIN"):$PATH"; else export PATH="$MOCK_BIN:$PATH"; fi; exec bash "$CUTOVER_SCRIPT" "$CI_COMMIT_SHA"'], { env, timeout: 120000 });
    let stdout = '', stderr = '';
    child.stdout.on('data', chunk => { stdout += chunk; });
    child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('error', reject);
    child.on('close', (status, signal) => resolve({ status, signal, stdout, stderr }));
  });
  return { root, releases, run, state: () => JSON.parse(readFileSync(join(root, 'state.json'), 'utf8')),
    events: () => readFileSync(join(root, 'events'), 'utf8').trim().split('\n'),
    close: () => rmSync(root, { recursive: true, force: true }) };
}

function stopped(f) {
  const state = f.state();
  for (const [id, c] of Object.entries(state.containers)) {
    if (['postgres', 'laya'].includes(id)) assert.equal(c.running, true, id);
    else { assert.equal(c.running, false, id); assert.equal(c.restart, 'no', id); }
  }
  for (const status of Object.values(state.units)) assert.equal(status, 'inactive');
}

// Each case starts a tree of shell and Node subprocesses. Running four trees at once
// starves the shared CI runner and can hit the subprocess timeout before assertions run.
describe('casino cutover safety', { concurrency: 1 }, () => {
const test = retryOnly ? nodeTest.skip : nodeTest;
const retryTest = retryOnly ? nodeTest : nodeTest.skip;
test('cutover stops all app writers before backup and deployment, preserving unrelated apps and prior artifacts', async () => {
  const f = fixture();
  try {
    const result = await f.run(); assert.equal(result.status, 0, result.stderr + result.stdout);
    const events = f.events();
    for (const id of ['oldmain', 'oldarena', 'oldracing', 'legacy']) {
      assert.ok(events.indexOf('stop:' + id) < events.indexOf('backup'));
      assert.equal(f.state().containers[id].restart, 'no');
    }
    assert.ok(events.indexOf('backup') < events.indexOf('deploy:migrate'));
    assert.ok(events.indexOf('stop-unit:seoulisland-roles-old.service') < events.indexOf('backup'));
    assert.equal(f.state().containers.postgres.running, true);
    assert.equal(f.state().containers.laya.running, true);
    const dir = join(f.releases, 'casino-chip-cutover');
    assert.equal(readFileSync(join(dir, 'before.dump'), 'utf8'), 'pre-migration');
    assert.equal(readFileSync(join(dir, 'prior-backend', 'old.jar'), 'utf8'), 'old binary');
    assert.equal(readFileSync(join(dir, 'prior-db', 'old.dump'), 'utf8'), 'old snapshot');
    assert.ok(existsSync(join(dir, 'complete'))); assert.ok(!existsSync(join(dir, 'pending')));
  } finally { f.close(); }
});

for (const flag of ['FAIL_BACKUP', 'FAIL_DEPLOY', 'RESURRECT_OLD', 'ROLE_PENDING', 'ROLE_FAILED', 'WRONG_JAR', 'OLD_COMMIT', 'MISSING_MIGRATION']) {
  test('cutover fails closed: ' + flag, async () => {
    const f = fixture([flag]);
    try {
      const result = await f.run(); assert.notEqual(result.status, 0, result.stdout);
      assert.ok(existsSync(join(f.releases, 'casino-chip-cutover', 'pending')));
      assert.ok(!existsSync(join(f.releases, 'casino-chip-cutover', 'complete')));
      stopped(f);
      if (flag === 'FAIL_BACKUP') assert.ok(!f.events().includes('deploy:migrate'));
    } finally { f.close(); }
  });
}

retryTest('pending retries cannot bypass quiescence and retain the first backup; completed attempts use normal deployment', async () => {
  const f = fixture(['FAIL_DEPLOY']);
  try {
    assert.notEqual((await f.run()).status, 0);
    rmSync(join(f.root, 'FAIL_DEPLOY'));
    writeFileSync(join(f.root, 'REUSE_SKIP'), '');
    const second = await f.run(); assert.equal(second.status, 0, second.stderr + second.stdout);
    assert.ok(f.events().includes('deploy:reuse-skip'));
    for (const role of ['main', 'arena', 'racing']) assert.ok(f.events().includes('activate:' + role));
    assert.equal(f.events().filter(x => x === 'backup').length, 1);
    const stops = f.events().filter(x => x.startsWith('stop:')).length;
    const third = await f.run(); assert.equal(third.status, 0, third.stderr + third.stdout);
    assert.equal(f.events().filter(x => x.startsWith('stop:')).length, stops);
  } finally { f.close(); }
});

test('CI executes the checked-out privileged wrapper instead of relying on an uninstalled repository copy', () => {
  const ci = readFileSync(new URL('../../.gitlab/ci/pipeline.yml', import.meta.url), 'utf8').split('deploy-ec2:')[1];
  const wrapper = readFileSync(script, 'utf8');
  assert.match(ci, /GIT_STRATEGY: fetch/);
  assert.match(ci, /sudo bash "\$CI_PROJECT_DIR\/deploy\/roles\/ec2\/casino-cutover\.sh"/);
  assert.doesNotMatch(ci, /^    - \/usr\/local\/bin\/seoulisland-deploy\.sh$/m);
  assert.match(wrapper, /git_server fetch origin master/);
  assert.doesNotMatch(wrapper, /git_server fetch origin main/);
  assert.match(wrapper, /DEPLOYER="\$\{CASINO_DEPLOYER:-\$SCRIPT_DIR\/seoulisland-deploy\.sh\}"/);
  const deployer = readFileSync(new URL('../../deploy/roles/ec2/seoulisland-deploy.sh', import.meta.url), 'utf8');
  assert.match(deployer, /git pull --ff-only origin master/);
  assert.doesNotMatch(deployer, /git pull --ff-only origin main/);
});


test('preflight retains only operation/control-flow names and hashes, never raw script values', () => {
  const sanitizer = fileURLToPath(new URL('../../scripts/casino-deploy-preflight.py', import.meta.url));
  const sample = [
    'PASSWORD=never-print-this', 'P=unlabelled-sensitive-value.sh',
    'if ! /usr/local/bin/seoulisland-activate.sh "$TAG"; then',
    '  docker start "$OLD"', 'else', '  pg_dump --dbname="$DATABASE" > "$DUMP"', 'fi',
    'TOKEN=another-private-value', 'echo "do not print arbitrary output"',
  ].join('\n');
  const code = 'import importlib.util,sys; sys.dont_write_bytecode=True; s=importlib.util.spec_from_file_location("sanitizer",sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); print(m.sanitize(sys.stdin.read()))';
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', code, sanitizer], { input: sample, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  for (const value of ['never-print-this', 'unlabelled-sensitive-value.sh', 'another-private-value', '$DATABASE', '$OLD', '$TAG', 'do not print arbitrary output']) assert.ok(!result.stdout.includes(value));
  assert.match(result.stdout, /IF/); assert.match(result.stdout, /docker start/); assert.match(result.stdout, /pg_dump/);
  const source = readFileSync(sanitizer, 'utf8');
  assert.match(source, /hashlib.sha256/);
  assert.doesNotMatch(source, /subprocess|os\.system|\.env\.runtime/);
});


test('preflight proves explicit dump failure exit and same completed stdout path without exposing values', () => {
  const sanitizer = fileURLToPath(new URL('../../scripts/casino-deploy-preflight.py', import.meta.url));
  const valid = '#!/bin/bash\nDIR=private-directory\nOUT="$DIR/private-dump-name"\nif ! docker exec database pg_dump -Fc -U private-user > "$OUT"; then\n rm -f "$OUT"\n echo "failed" >&2\n exit 1\nfi\necho "$OUT"\n';
  const samples = [
    [valid, true, true],
    [valid.replace('exit 1', 'exit 0'), false, false],
    [valid.replace('exit 1', 'exit 256'), false, false],
    [valid.replace('if ! ', 'if '), false, false],
    [valid.replace('fi\necho "$OUT"', 'fi\necho "$OTHER"'), true, false],
    [valid.replace('fi\necho "$OUT"', 'fi\nOUT=changed-private-path\necho "$OUT"'), true, false],
    [valid.replace('exit 1', 'if condition; then\nexit 1\nfi'), false, false],
  ];
  const code = 'import importlib.util,sys,json; sys.dont_write_bytecode=True; s=importlib.util.spec_from_file_location("sanitizer",sys.argv[1]); m=importlib.util.module_from_spec(s); s.loader.exec_module(m); print(json.dumps([m.structural_facts(t) for t in json.load(sys.stdin)]))';
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', code, sanitizer], { input: JSON.stringify(samples.map(([text]) => text)), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  const facts = JSON.parse(result.stdout);
  samples.forEach(([, failure, samePath], index) => {
    assert.equal(facts[index].negatedPgDumpGuardExitsNonzeroObserved, failure, String(index));
    assert.equal(facts[index].successfulPrintedPathMatchesDumpRedirectObserved, samePath, String(index));
  });
  for (const value of ['private-directory', 'private-dump-name', 'private-user', 'changed-private-path', 'OUT', 'OTHER']) assert.ok(!result.stdout.includes(value));
  const source = readFileSync(sanitizer, 'utf8');
  assert.match(source, /Path\("\/usr\/local\/bin\/seoulisland-activate-role\.sh"\)/);
  assert.match(source, /86ba3db9e66716cf3ffc8cab7498d494275cc28a3b7d8fe7d4bc1d2baf1f94b9/);
});


test('deploy checkout preserves legacy root-owned artifacts until the capture returns ownership', () => {
  const ci = readFileSync(new URL('../../.gitlab/ci/pipeline.yml', import.meta.url), 'utf8');
  const job = ci.split('deploy-ec2:')[1].split('\n\n')[0];
  assert.match(job, /GIT_CLEAN_FLAGS: "-ffdx -e casino-preflight\/"/);
  assert.doesNotMatch(ci, /^casino-deploy-preflight:/m);
  assert.doesNotMatch(ci, /casino-cutover-preflight/);
  const sanitizer = fileURLToPath(new URL('../../scripts/casino-deploy-preflight.py', import.meta.url));
  const code = `import importlib.util,sys,tempfile,json,os
from pathlib import Path
from unittest.mock import patch
sys.dont_write_bytecode=True
s=importlib.util.spec_from_file_location("sanitizer",sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
with tempfile.TemporaryDirectory() as directory:
 root=Path(directory);sample=root/"installed.sh";sample.write_text("exit 1\\n");output=root/"capture"
 m.SCRIPTS=(sample,)
 with patch.object(m.os,"name","posix"),patch.dict(m.os.environ,{"SUDO_UID":"1001","SUDO_GID":"1002"}),patch.object(m.os,"chown",create=True) as ownership:
  m.capture(output)
  success=len(ownership.call_args_list)==3 and all(c.args[1:]==(1001,1002) and c.kwargs=={"follow_symlinks":False} for c in ownership.call_args_list)
  ownership.reset_mock();m.SCRIPTS=(sample,root/"missing.sh")
  try:m.capture(output)
  except FileNotFoundError:pass
  else:raise AssertionError("missing script must fail")
  partial=len(ownership.call_args_list)==3
 with patch.object(m.os,"name","posix"),patch.dict(m.os.environ,{},clear=True),patch.object(m.os,"chown",create=True) as ownership:
  m.restore_runner_ownership(output);absent=not ownership.called
 print(json.dumps({"success":success,"partial":partial,"absent":absent}))`;
  const result = spawnSync(process.platform === 'win32' ? 'python' : 'python3', ['-c', code, sanitizer], { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), { success: true, partial: true, absent: true });
});

});

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {agentHomeEntrances} from '../../scripts/export-agent-home-entrances.mjs';
// @covers shared/agent-home-entrances.json
test('server residential entrances stay identical to canonical game entrances',()=>{
  const actual=JSON.parse(fs.readFileSync(new URL('../../shared/agent-home-entrances.json',import.meta.url),'utf8'));
  assert.deepEqual(actual,agentHomeEntrances());assert.ok(actual.buildings.length>0);
  assert.equal(new Set(actual.buildings.map(b=>b.code)).size,actual.buildings.length);
  assert.ok(actual.buildings.every(b=>[b.x,b.z,b.yaw].every(Number.isFinite)));
});

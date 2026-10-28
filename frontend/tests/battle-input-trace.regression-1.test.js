import test from 'node:test';
import assert from 'node:assert/strict';
import {BattleInputTrace} from '../src/game/minigames/battleInputTrace.js';

// Regression: origin investigation lost initial edges to typematic repeats and had no wall-clock correlation.
// Found on 2026-10-26; report: .gstack/qa-reports/input-origin-20261026-03/report.md
function fixture(enabled=true){
 const doc=new EventTarget();doc.defaultView=new EventTarget();doc.hasFocus=()=>true;doc.closest=()=>null;
 // Normalize Node's boolean capture handling; the fixture is not a browser event-dispatch claim.
 for(const target of [doc,doc.defaultView])for(const method of ['addEventListener','removeEventListener']){
  const native=target[method].bind(target);target[method]=(type,fn,options)=>native(type,fn,{capture:typeof options==='boolean'?options:!!options?.capture});
 }
 const canvas={ownerDocument:doc};doc.pointerLockElement=canvas;
 const trace=new BattleInputTrace(canvas,enabled);
 const emit=(type,more={})=>{const event=new Event(type);for(const [key,value]of Object.entries(more))Object.defineProperty(event,key,{value});doc.dispatchEvent(event);};
 return {doc,trace,emit};
}

test('a long held key cannot erase the initial nonrepeat down edge',()=>{
 const h=fixture();h.emit('keydown',{code:'KeyW',repeat:false});
 for(let n=0;n<400;n++)h.emit('keydown',{code:'KeyW',repeat:true});
 h.emit('keyup',{code:'KeyW'});
 assert.ok(h.trace.rows.some(r=>r.code==='KeyW'&&r.type==='keydown'&&!r.repeat));
 assert.equal(h.trace.counts.keydown,401);h.trace.dispose();
});

test('every retained edge has an epoch timestamp for OS trace correlation',()=>{
 const h=fixture(),before=Date.now();h.emit('keydown',{code:'KeyQ'});const row=h.trace.rows[0];
 assert.ok(Number.isFinite(row.observedAt));assert.ok(row.observedAt>=before&&row.observedAt<=Date.now());h.trace.dispose();
});

test('inherited contenteditable input is excluded from diagnostic records',()=>{
 const h=fixture();h.doc.isContentEditable=true;h.emit('keydown',{code:'KeyW'});
 assert.equal(h.trace.rows.length,0);assert.equal(h.trace.counts.keydown,undefined);h.trace.dispose();
});

test('disabled or disposed tracing does not observe game input',()=>{
 const disabled=fixture(false);disabled.emit('keydown',{code:'KeyW'});assert.equal(disabled.trace.rows.length,0);
 const h=fixture();h.trace.dispose();h.emit('keydown',{code:'KeyW'});assert.equal(h.trace.rows.length,0);
});

test('origin snapshots are bounded and detached from the live event ledger',()=>{
 const h=fixture();for(let n=0;n<1000;n++)h.emit(n%2?'keyup':'keydown',{code:'KeyW'});
 const snapshot=h.trace.snapshot();assert.equal(snapshot.firstEdges.length,16);assert.equal(snapshot.recentEdges.length,128);
 assert.deepEqual(snapshot.keyCounts.KeyW,{down:500,up:500,repeats:0});
 snapshot.keyCounts.KeyW.down=0;snapshot.firstEdges[0].code='secret';snapshot.counts.keydown=0;
 assert.equal(h.trace.keyCounts.KeyW.down,500);assert.equal(h.trace.firstEdges[0].code,'KeyW');assert.equal(h.trace.counts.keydown,500);h.trace.dispose();
});

test('only locked mouse deltas are aggregated; diagnostics do not consume input',()=>{
 const h=fixture();const event=new Event('mousemove',{cancelable:true});Object.defineProperties(event,{movementX:{value:10},movementY:{value:-4},buttons:{value:0}});
 h.doc.dispatchEvent(event);assert.equal(event.defaultPrevented,false);assert.deepEqual({...h.trace.mouse,lastObservedAt:null},{events:1,freeEvents:1,dx:10,dy:-4,lastObservedAt:null});
 h.doc.pointerLockElement=null;h.doc.dispatchEvent(event);assert.equal(h.trace.mouse.events,1);h.trace.dispose();
});

test('a new diagnostic session clears metadata without changing input or enabling a disabled trace',()=>{
 const h=fixture();h.emit('keydown',{code:'KeyR'});h.trace.reset();assert.equal(h.trace.snapshot().recentEdges.length,0);assert.deepEqual(h.trace.counts,{});assert.deepEqual(h.trace.keyCounts,{});
 h.emit('keyup',{code:'KeyR'});assert.equal(h.trace.keyCounts.KeyR.up,1);h.trace.dispose();
 const disabled=fixture(false);disabled.trace.reset();disabled.emit('keydown',{code:'KeyW'});assert.equal(disabled.trace.snapshot().enabled,false);assert.equal(disabled.trace.rows.length,0);
});

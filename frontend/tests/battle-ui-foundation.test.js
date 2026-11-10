import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {battleUiIcon, paintBattleUiIcon, BATTLE_UI_ICON_NAMES} from '../src/game/minigames/battleUiIcons.js';
import {BATTLE_UI_ICON_ART} from '../src/game/minigames/battleUiIconCatalog.js';
import {createHash} from 'node:crypto';

const css = readFileSync(new URL('../src/styles/battle-ui.css', import.meta.url), 'utf8');
const sources = new Map([
  ['/battle-assets/ui/icons/ranger-menu-v1.png', readFileSync(new URL('../public/battle-assets/ui/icons/ranger-menu-v1.png', import.meta.url))],
  ['/battle-assets/ui/icons/ranger-hud-v1.png', readFileSync(new URL('../public/battle-assets/ui/icons/ranger-hud-v1.png', import.meta.url))],
]);
const provenance = JSON.parse(readFileSync(new URL('../public/battle-assets/ui/icons/provenance.json', import.meta.url), 'utf8'));

test('catalog preserves names and deeply frozen, bounded PNG frames', () => {
  const old = ['play','back','close','settings','workshop','practice','guide','history','party','copy','retry','check','warning','trophy','heart','ammo','zone','audio','pause','exit'];
  const added = ['pistol','rifle','shotgun','heal','ammo-pistol','ammo-rifle','ammo-shotgun','camera-first','camera-third','bot','mobility','aim'];
  assert.deepEqual([...BATTLE_UI_ICON_NAMES].sort(), [...old,...added].sort());
  assert.ok(Object.isFrozen(BATTLE_UI_ICON_NAMES) && Object.isFrozen(BATTLE_UI_ICON_ART));
  for (const art of Object.values(BATTLE_UI_ICON_ART)) {
    assert.ok(Object.isFrozen(art) && Object.isFrozen(art.frame));
    const png = sources.get(art.source);
    assert.ok(png);
    assert.equal(png.subarray(0,8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(png.readUInt32BE(16), art.width); assert.equal(png.readUInt32BE(20), art.height);
    assert.equal(png[25], 6, 'atlas retains alpha transparency');
    const [x,y,w,h] = art.frame;
    assert.ok(x>=0 && y>=0 && w>0 && w===h && x+w<=art.width && y+h<=art.height && w<art.width && h<art.height);
  }
  for (const sheet of provenance.sheets) {
    assert.equal(createHash('sha256').update(sources.get('/battle-assets/ui/icons/'+sheet.file)).digest('hex'), sheet.sha256);
  }
});

test('icons clip raster art and preserve accessibility with fresh DOM', t => {
  const nodes=[];
  const prior=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{configurable:true,value:{createElementNS(ns,tag){
    const node={ns,tag,attrs:{},children:[],setAttribute(k,v){this.attrs[k]=v;},append(child){this.children.push(child);}}; nodes.push(node); return node;
  }}});
  t.after(()=>prior?Object.defineProperty(globalThis,'document',prior):delete globalThis.document);
  for (const name of BATTLE_UI_ICON_NAMES) {
    const art=BATTLE_UI_ICON_ART[name], [x,y,size]=art.frame, root=battleUiIcon(name), crop=root.children[0], image=crop.children[0];
    assert.equal(root.tag,'svg'); assert.equal(root.attrs.viewBox,`0 0 ${size} ${size}`); assert.equal(root.attrs.preserveAspectRatio,'xMidYMid meet');
    assert.equal(root.attrs['aria-hidden'],'true'); assert.equal(root.attrs.focusable,'false'); assert.equal(root.attrs.class,'battle-ui-icon');
    assert.equal(root.children.length,1); assert.equal(crop.tag,'svg'); assert.equal(crop.attrs.viewBox,`${x} ${y} ${size} ${size}`); assert.equal(crop.attrs.overflow,'hidden');
    assert.equal(crop.attrs.width,String(size)); assert.equal(crop.attrs.height,String(size)); assert.equal(crop.children.length,1);
    assert.equal(image.tag,'image'); assert.equal(image.attrs.href,art.source); assert.equal(image.attrs.width,String(art.width)); assert.equal(image.attrs.height,String(art.height));
    assert.notEqual(root,battleUiIcon(name));
  }
  const label='<img src=x onerror=alert(1)> 연결 불안정', icon=battleUiIcon('warning',label);
  assert.equal(icon.attrs.role,'img'); assert.equal(icon.attrs['aria-label'],label); assert.equal(icon.attrs['aria-hidden'],undefined);
  const count=nodes.length;
  for(const name of ['missing','toString','constructor','__proto__','',null,1,{}]) assert.throws(()=>battleUiIcon(name),RangeError);
  for(const invalid of ['', '   ', 0, false, {}, []]) assert.throws(()=>battleUiIcon('play',invalid),TypeError);
  assert.equal(nodes.length,count);
});

test('HUD updates are atomic and crop to source frames using CSS background offsets', () => {
  const writes=[], target={style:{setProperty(...args){writes.push(args);}}};
  for(const slot of ['gun','loot','view']) for(const name of BATTLE_UI_ICON_NAMES) {
    const before = writes.length;
    paintBattleUiIcon(target,slot,name);
    assert.equal(writes.length, before + 1);
    const [property,value]=writes.at(-1), art=BATTLE_UI_ICON_ART[name], [x,y,size]=art.frame;
    assert.equal(property,`--battle-${slot}-icon`);
    const match=value.match(/^url\("([^"]+)"\) ([\d.]+)% ([\d.]+)% \/ ([\d.]+)% ([\d.]+)% no-repeat$/);
    assert.ok(match); assert.equal(match[1],art.source);
    const [, ,px,py,sx,sy]=match.map((v,i)=>i<2?v:Number(v));
    const box=40, close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9);
    close((box-box*sx/100)*px/100,-box*x/size); close((box-box*sy/100)*py/100,-box*y/size);
    close(box*sx/100,box*art.width/size); close(box*sy/100,box*art.height/size);
  }
  assert.equal(writes.length,3*BATTLE_UI_ICON_NAMES.length);
  const count=writes.length;
  for(const slot of ['bot','',null,{},'GUN']) assert.throws(()=>paintBattleUiIcon(target,slot,'play'),RangeError);
  for(const name of ['missing','toString',null]) assert.throws(()=>paintBattleUiIcon(target,'gun',name),RangeError);
  for(const invalid of [null,{}, {style:{}}, {style:{setProperty:1}}]) assert.throws(()=>paintBattleUiIcon(invalid,'gun','play'),TypeError);
  assert.equal(writes.length,count);
});

test('paper, primary, danger, selected and focus roles have readable contrast', () => {
  const tokens = Object.fromEntries([...css.matchAll(/--(battle-[a-z-]+):(#\w{6});/g)].map(([,name,value]) => [name,value]));
  const luminance = hex => {
    const channels = hex.slice(1).match(/../g).map(part => parseInt(part,16)/255).map(v => v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
    return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
  };
  for (const [fg,bg,min] of [
    ['ink','surface',4.5],['muted','surface',4.5],['on-primary','primary',4.5],
    ['on-primary','primary-hover',4.5],['danger','danger-soft',4.5],
    ['primary','selected',4.5],['warning','surface',4.5],['focus','surface',3],
  ]) {
    const a=luminance(tokens[`battle-${fg}`]),b=luminance(tokens[`battle-${bg}`]);
    assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05)>=min, `${fg} on ${bg} meets ${min}:1`);
  }
});

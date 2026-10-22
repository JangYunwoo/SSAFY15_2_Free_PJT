import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EXTERIOR_NAMES, makePropertyExterior } from '../game/propertyExteriors.js';
import { blockerText } from '../game/housing.js';
import '../styles/property.css';

const number = (n) => Number(n || 0).toLocaleString();

// Native modal dialogs keep keyboard focus inside the active property screen.
// Portaling also prevents the HUD's zoom setting from shifting the board off center.
export function PropertyModal({ children, onClose, label, board = false }) {
  const dialog = useRef(null);
  useEffect(() => {
    const node = dialog.current;
    node.showModal();
    return () => node.close();
  }, []);
  return createPortal(<dialog ref={dialog} id={board ? 'shopPanel' : undefined}
    className={board ? 'panel shop-realty' : 'property-modal'} aria-label={label}
    onCancel={e => { e.preventDefault(); e.stopPropagation(); onClose(); }}
    onKeyDown={e => e.stopPropagation()}>
    {children}
  </dialog>, document.body);
}

export function PropertyPreview({ style }) {
  const host = useRef(null);
  const changeView = useRef(null);
  const [view,setView] = useState('orbit');
  const [error,setError] = useState(false);
  useEffect(() => {
    const el=host.current;
    let renderer;
    try { renderer=new THREE.WebGLRenderer({antialias:true,alpha:true}); }
    catch { setError(true); return; }
    setError(false);
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1,2)); el.appendChild(renderer.domElement);
    const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera(38,1,.1,100);
    scene.add(new THREE.HemisphereLight('#ffffff','#9b9d85',2.5));
    const light=new THREE.DirectionalLight('#ffffff',2); light.position.set(4,6,5); scene.add(light);
    const model=makePropertyExterior(style); scene.add(model);
    const controls=new OrbitControls(camera,renderer.domElement);
    controls.enablePan=false; controls.enableDamping=true; controls.minDistance=2; controls.maxDistance=40;
    const bounds=new THREE.Box3().setFromObject(model),center=bounds.getCenter(new THREE.Vector3());
    const corners=[];
    for(const x of [bounds.min.x,bounds.max.x]) for(const y of [bounds.min.y,bounds.max.y]) for(const z of [bounds.min.z,bounds.max.z]) corners.push(new THREE.Vector3(x,y,z).sub(center));
    let preset='orbit';
    const frame=() => {
      const direction=new THREE.Vector3(...(preset==='top'?[0,1,.001]:preset==='front'?[0,.1,1]:[1,.65,1])).normalize();
      camera.up.set(...(preset==='top'?[0,0,-1]:[0,1,0]));
      const right=new THREE.Vector3().crossVectors(camera.up,direction).normalize();
      const up=new THREE.Vector3().crossVectors(direction,right).normalize();
      const halfWidth=Math.max(...corners.map(v=>Math.abs(v.dot(right))));
      const halfHeight=Math.max(...corners.map(v=>Math.abs(v.dot(up))));
      const depth=Math.max(...corners.map(v=>Math.abs(v.dot(direction))));
      const tangent=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
      const distance=(Math.max(halfWidth/(tangent*camera.aspect),halfHeight/tangent)+depth)*1.08;
      camera.position.copy(center).addScaledVector(direction,distance);controls.target.copy(center);controls.update();
    };
    changeView.current = next => {preset=next;frame();};
    setView('orbit');
    const resize=() => {
      const width=el.clientWidth || 320,height=el.clientHeight || 220;
      renderer.setSize(width,height); camera.aspect=width/height; camera.updateProjectionMatrix();frame();
    };
    const observer=new ResizeObserver(resize); observer.observe(el); resize();
    renderer.setAnimationLoop(() => { controls.update(); renderer.render(scene,camera); });
    return () => { changeView.current=null; observer.disconnect(); renderer.setAnimationLoop(null); controls.dispose(); model.geometry.dispose(); model.material.dispose(); renderer.dispose(); renderer.domElement.remove(); };
  },[style]);
  return <figure className="property-exterior"><div ref={host} role="img" aria-label={`${EXTERIOR_NAMES[style] || '건물'} 외관 모형`} />
    {!error && <nav className="property-preview-controls" aria-label="건물 보기 방향">{[['orbit','입체'],['front','정면'],['top','위에서']].map(([key,label])=><button type="button" key={key} aria-pressed={view===key} onClick={()=>{setView(key);changeView.current?.(key);}}>{label}</button>)}</nav>}
    <figcaption className={error ? 'property-preview-error' : undefined}>{error ? '3D 외관을 표시하지 못했어요. 상세 정보에서 건물 정보를 확인해 주세요.' : `${EXTERIOR_NAMES[style] || '건물'} 외관 모형 · 드래그로 회전`}</figcaption></figure>;
}

export function PropertyDetails({ property:p, engine, coins, busy, act, onClose, showPreview = true }) {
  const [templates,setTemplates]=useState([]),[templateError,setTemplateError]=useState('');
  const [chosen,setChosen]=useState(null),[invitation,setInvitation]=useState(null),[message,setMessage]=useState('');
  const land=p.developmentStage === 'LAND', owned=!!p.propertyId;
  useEffect(() => {
    let live=true;
    if (land && owned) engine.homeTemplates().then(r => { if(live) setTemplates(r.items || []); }).catch(e => { if(live) setTemplateError(e.message || '건축 설계를 불러오지 못했어요'); });
    return () => { live=false; };
  },[engine,land,owned]);
  const perform=async(fn) => {
    setMessage('');
    return act(async() => { try { return await fn(); } catch(e) { setMessage(e.message || '처리하지 못했어요. 다시 시도해 주세요.'); return null; } });
  };
  return <section className="property-detail" aria-label={`${p.name} 상세`}>
    <div className="property-detail-head"><h3>{p.name}</h3><button type="button" className="btn" onClick={onClose}>상세 닫기</button></div>
    {(showPreview || chosen) && <PropertyPreview style={chosen?.exteriorStyle || p.exteriorStyle || 'HANOK'} />}
    <p>{land ? '빈 토지예요. 구매 후 건물을 지으면 실내·차고·수익 기능이 열려요.' : `${p.classDisplayName || '서울섬 건물'} · 외관이 갖춰진 건물이에요. 입장해서 꾸미고 친구를 초대할 수 있어요.`}</p>
    <dl className="property-facts"><div><dt>{owned ? '매입 금액' : '매물 가격'}</dt><dd>{number(p.purchasePrice ?? p.price)} 벨</dd></div><div><dt>차고</dt><dd>{p.garageSlots}칸</dd></div><div><dt>분당 순수익</dt><dd>{number(p.netIncomePerMinute)} 벨</dd></div></dl>
    <dl className="property-facts"><div><dt>분당 수입</dt><dd>{number(p.incomePerMinute)} 벨</dd></div><div><dt>분당 유지비</dt><dd>{number(p.maintenancePerMinute)} 벨</dd></div><div><dt>투자금 회수</dt><dd>{(p.paybackMinutes ?? p.sellQuote?.paybackMinutes) ? `${number(p.paybackMinutes ?? p.sellQuote?.paybackMinutes)}분` : '수익 없음'}</dd></div></dl>
    {owned && p.netIncomePerMinute>0 && <p className="property-income-note">1분마다 순수익이 쌓여요. 최대 {number(p.offlineCapMinutes)}분 적립 · 수익 받기로 벨을 챙겨 보세요.</p>}
    {(p.sellBlockers || []).map(b => <p key={b.code} className="realty-blocker">{blockerText(b)}</p>)}
    {land && owned && <>
      <fieldset disabled={busy || p.status !== 'ACTIVE'}><legend>이 토지에 지을 건물</legend>
        {templates.map(t => <label className="property-blueprint" key={t.code}><input type="radio" name={`build-${p.propertyId}`} checked={chosen?.code===t.code} onChange={() => setChosen(t)} />
          <span><b>{t.name}</b><small>건축 {number(t.buildCost)}벨 · 차고 {t.garageSlots}칸 · 순수익 {number(t.netIncomePerMinute)}벨/분</small></span></label>)}
      </fieldset>
      {templateError && <p role="alert">{templateError}</p>}
      {!templates.length && !templateError && <p role="status">건축 설계를 불러오는 중…</p>}
      {chosen && <div className="property-build-confirm"><p><b>{chosen.name}</b>을 지을까요? {number(chosen.buildCost)}벨을 사용하고 {number(coins-chosen.buildCost)}벨이 남아요. 완공 후 건물 종류는 바꿀 수 없어요. 판매가 기준에 건축비가 더해져요.</p>
        <button type="button" className="btn green" disabled={busy || coins<chosen.buildCost || p.status!=='ACTIVE'} onClick={() => perform(async() => {
          const r=await engine.buildHome(p.propertyId,chosen.code); if(r.ok) setChosen(null); else setMessage(r.message); return r;
        })}>{coins<chosen.buildCost ? '건축비가 모자라요' : `${number(chosen.buildCost)}벨로 건축 확정`}</button></div>}
    </>}
    {owned && !land && <div className="property-invite">
      <p>초대 코드를 받은 로그인한 친구가 24시간 동안 방문할 수 있어요. 새 코드를 발급하거나 초대를 닫으면 기존 방문 권한도 끝나요. 친구는 가구와 재화를 바꿀 수 없어요.</p>
      <div className="property-buttons"><button type="button" className="btn green" disabled={busy || p.status!=='ACTIVE'} onClick={() => perform(async() => { setInvitation(await engine.inviteHome(p.spaceId)); return null; })}>친구 초대 코드 만들기</button>
      <button type="button" className="btn" disabled={busy || p.status!=='ACTIVE'} onClick={() => perform(async() => { await engine.revokeHomeInvites(p.spaceId); setInvitation(null); setMessage('모든 초대를 닫았어요. 방문 중인 친구도 섬으로 돌아가요.'); return null; })}>초대 닫기</button></div>
      {invitation && <label>친구에게 전달할 코드<input className="property-code" readOnly value={invitation.code} onFocus={e => e.target.select()} /><small>만료: {new Date(invitation.expiresAt).toLocaleString('ko-KR')} · 선택 후 복사해 주세요.</small></label>}
    </div>}
    {message && <p role="status" aria-live="polite">{message}</p>}
  </section>;
}

export function PropertyVisit({engine,busy,act}) {
  const [code,setCode]=useState(''),[error,setError]=useState('');
  return <form className="property-visit" onSubmit={e => { e.preventDefault(); setError(''); act(async() => {
    try { if(!await engine.visitHome(code.trim())) setError('입장하지 못했어요. 초대가 유효한지 확인해 주세요.'); }
    catch(err) { setError(err.message || '초대 코드를 확인해 주세요.'); } return null;
  }); }}><h3>친구 부동산 놀러 가기</h3><p>친구에게 받은 초대 코드를 붙여 넣어 주세요. 같은 집에서 함께 걷고 채팅할 수 있어요. 꾸미기와 운영은 집주인만 할 수 있어요.</p>
    <label htmlFor="property-visit-code">초대 코드</label><input id="property-visit-code" autoComplete="off" spellCheck="false" maxLength={32} value={code} onChange={e => setCode(e.target.value)} disabled={busy} required />
    <button type="submit" className="btn green" disabled={busy || !/^[A-Za-z0-9_-]{32}$/.test(code.trim())}>친구 부동산 방문</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}

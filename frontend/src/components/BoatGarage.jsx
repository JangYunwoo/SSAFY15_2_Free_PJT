import { useCallback, useEffect, useRef, useState } from 'react';
import DrawCanvas from './DrawCanvas.jsx';
import DrawnVehicleBuild from './DrawnVehicleBuild.jsx';
import { createDrawnVehicle, deleteDrawnVehicle, DRAWN_SAVE_COST } from '../api/drawnVehicleApi.js';
import { uploadImage } from '../api/generationApi.js';
import { boatApi, friendlyError } from '../api/boatAquariumApi.js';
import { newKey } from '../api/v1.js';
import { ACCEPT, checkImageFile, readImage, UPLOAD_ERRORS } from '../vehicle/drawing3d/imageInput.js';
import { boatBody } from '../vehicle/boatBody.js';

// ⛵ 차고 · 보트 탭: 내 보트 목록(고르기 · 지우기) · 새 보트 그리기 → 3D 만들기 → 꾸미기 · 미리보기 → 이름 정하고 저장
//  그리기 판 · 3D 만들기 · 꾸미기는 자동차와 같은 것 (DrawCanvas · DrawnVehicleBuild). 저장만 vehicleType 'BOAT'
//  저장 실패 복구: 결과를 모르는 실패(통신 · 5xx)는 같은 키로 다시 → 보트가 두 척 생기지 않음 (DrawnRideActions 와 같은 방식)

const blobImage = (blob) => async () => { const r = await readImage(blob); if (!r.ok) throw new Error(r.code); return r.image; };
let seq = 0;

export default function BoatGarage({ engine, member, onCoins }) {
  const [mode, setMode] = useState('list'); // list | draw | build
  const [state, setState] = useState({ loading: true });
  const [note, setNote] = useState('');
  const [board, setBoard] = useState(null);
  const [request, setRequest] = useState(null);
  // 이미지 올리기 (자동차와 같은 검사 · 읽기): { blob, url, image } — 있으면 판 대신 이 이미지로 3D 보트를 만듦
  const [upload, setUpload] = useState(null);
  const fileRef = useRef(null);
  useEffect(() => () => { if (upload?.url) URL.revokeObjectURL(upload.url); }, [upload]);

  const load = useCallback(async () => {
    try { setState(await boatApi.overview()); } catch (e) { setState({ error: friendlyError(e, '보트 목록을 불러오지 못했어요.') }); }
  }, []);
  useEffect(() => { if (member) void load(); }, [member, load]);

  if (!member) return <div className="garage-body"><p className="garage-note">로그인하면 보트를 그려서 저장할 수 있어요.</p></div>;

  const items = state.items || [];
  const full = items.length >= (state.max || 5);

  async function select(id) {
    setNote('');
    try { await boatApi.select(id); await load(); await engine?.boatRefresh?.(); setNote('이 보트를 타요. 선착장에서 E 를 눌러 꺼내 보세요.'); }
    catch (e) { setNote(friendlyError(e, '보트를 고르지 못했어요.')); }
  }
  async function remove(b) {
    if (!window.confirm(`${b.name} 보트를 지울까요? 지우면 되돌릴 수 없어요.`)) return;
    try { await deleteDrawnVehicle(b.id); await load(); await engine?.boatRefresh?.(); setNote('보트를 지웠어요.'); }
    catch (e) { setNote(friendlyError(e, '보트를 지우지 못했어요.')); }
  }
  // 이미지 파일: 형식(매직 바이트) · 크기 · 해상도를 먼저 보고, 통과하면 판 대신 이 이미지를 씀 (GaragePanel.pickFile 과 같음)
  async function pickFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setNote('');
    const head = await checkImageFile(file);
    const r = head.ok ? await readImage(file, { checked: head }) : head;
    if (!r.ok) { setNote(UPLOAD_ERRORS[r.code] || UPLOAD_ERRORS.decode); return; }
    setUpload({ blob: file, url: URL.createObjectURL(file), image: r.image });
  }
  async function build() {
    if (upload) {
      const { image, blob } = upload;
      setNote('');
      setRequest({ id: ++seq, load: async () => image, blob, view: 'side' });
      setMode('build');
      return;
    }
    if (!board || board.isEmpty()) { setNote('먼저 보트를 그리거나 이미지를 올려 주세요.'); return; }
    setNote('');
    const blob = await board.toBlob();
    setRequest({ id: ++seq, load: blobImage(blob), blob, view: 'side' });
    setMode('build');
  }
  const saved = async () => { setRequest(null); setMode('list'); await load(); await engine?.boatRefresh?.(); };

  return (
    <div className="garage-body boat-garage">
      {note && <p className="garage-note" role="status">{note}</p>}
      {mode === 'list' && (
        <>
          {state.loading && <p>불러오는 중…</p>}
          {state.error && <p role="alert">{state.error}</p>}
          {!state.loading && !state.error && (
            <>
              <p className="garage-note">보트를 직접 그리거나 이미지로 만들어 저장하고, 선착장에서 꺼내 바다로 나가 낚시해요. ({items.length}/{state.max || 5}척)</p>
              {!!items.length && !state.active && <p className="garage-note">고른 보트는 선착장에서 E → '꺼내서 타기'로 타요.</p>}
              {state.active && <p className="garage-note">지금 띄운 보트: {state.active.pier?.name || ''} 선착장{state.active.aboard ? ' (타는 중)' : ''}. 다른 보트를 고르려면 먼저 회수해 주세요.</p>}
              <ul className="boat-list">
                {items.map((b) => (
                  <li key={b.id} className={`boat-item${b.selected ? ' on' : ''}`}>
                    {b.sourceUrl ? <img src={b.sourceUrl} alt="" /> : <span className="boat-swatch" style={{ background: b.colors?.[0] || '#f28c28' }} />}
                    <b>{b.name}</b>
                    {/* 여기서는 고르기만. 타기는 선착장에서 E → 선착장 메뉴 '꺼내서 타기' */}
                    {b.selected ? <span className="pill">✓ 고른 보트</span>
                      : <button type="button" className="btn" onClick={() => select(b.id)}>이 보트 고르기</button>}
                    <button type="button" className="btn" onClick={() => remove(b)}>지우기</button>
                  </li>
                ))}
              </ul>
              <button type="button" className="btn green big" disabled={full} onClick={() => { setNote(''); setMode('draw'); }}>
                {full ? '보트가 꽉 찼어요 (지운 뒤 만들기)' : '🎨 새 보트 만들기 (그리기 · 이미지)'}</button>
            </>
          )}
        </>
      )}
      {mode === 'draw' && (
        <div className="boat-draw">
          <p className="garage-note">옆에서 본 보트를 그리거나 이미지를 올려요. 색칠한 모양이 그대로 3D 보트 몸통이 돼요.</p>
          {upload && (
            <div className="drawn-upload">
              <img src={upload.url} alt="올린 보트 이미지" />
              <button type="button" className="btn" onClick={() => setUpload(null)}>이미지 빼고 직접 그리기</button>
            </div>
          )}
          <div className={upload ? 'hidden' : undefined}>
            <DrawCanvas onReady={setBoard} view="side" subject="ride" vehicleGuide={false} label="보트" active={!upload} />
          </div>
          <div className="boat-draw-actions">
            <input ref={fileRef} type="file" accept={ACCEPT} className="hidden" onChange={pickFile} aria-label="보트 이미지 파일 고르기" />
            <button type="button" className="btn" onClick={() => setMode('list')}>취소</button>
            <button type="button" className="btn" onClick={() => fileRef.current?.click()}>📁 이미지 올리기</button>
            <button type="button" className="btn green big" onClick={build}>3D 보트 만들기</button>
          </div>
        </div>
      )}
      {mode === 'build' && request && (
        <DrawnVehicleBuild request={request} onBack={() => { setRequest(null); setMode('draw'); }} actions={(model) => (
          <BoatSaveActions model={model} blob={request.blob} onCoins={onCoins} onCancel={() => { setRequest(null); setMode('list'); }} onSaved={saved} />
        )} />
      )}
    </div>
  );
}

function BoatSaveActions({ model, blob, onCoins, onCancel, onSaved }) {
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState('');
  const pending = useRef(null); // { key, fileId, body }

  async function save() {
    if (saving) return;
    const body = boatBody(model, name);
    const same = pending.current && JSON.stringify(pending.current.body) === JSON.stringify(body);
    if (!same && !window.confirm(`보트를 저장할까요? ${DRAWN_SAVE_COST}냥이 들어요.`)) return;
    if (!same) pending.current = { key: newKey(), fileId: pending.current?.fileId ?? null, body };
    const p = pending.current;
    setSaving(true); setNote('');
    try {
      if (!p.fileId) p.fileId = (await uploadImage(blob)).fileId;
      const res = await createDrawnVehicle({ ...body, sourceFileId: p.fileId }, p.key);
      pending.current = null;
      if (res.coinBalance != null) onCoins?.(res.coinBalance);
      // 처음 만든 보트면 바로 탈 보트로 고름
      try { const o = await boatApi.overview(); if (!o.selectedId) await boatApi.select(res.id); } catch { /* 고르기는 목록에서 다시 */ }
      await onSaved(res);
    } catch (e) {
      const known = e?.status >= 400 && e.status < 500;
      if (e?.code === 'SOURCE_FILE_NOT_FOUND') p.fileId = null;
      else if (known) pending.current = null;
      setNote(e?.code === 'INSUFFICIENT_COIN' ? `냥이 모자라요. 보트 저장에는 ${DRAWN_SAVE_COST}냥이 들어요.`
        : known ? friendlyError(e, '저장하지 못했어요.') : '통신이 끊겼어요. 다시 누르면 이어서 저장해요.');
    } finally { setSaving(false); }
  }

  return (
    <>
      {note && <p className="vc-notice error drawn-save-note" role="status">{note}</p>}
      <input className="vc-name" value={name} maxLength={30} placeholder="보트 이름" aria-label="보트 이름" onChange={(e) => setName(e.target.value)} />
      <button type="button" className="btn" disabled={saving} onClick={onCancel}>저장 취소</button>
      <button type="button" className="btn green big" disabled={saving} onClick={save}>{saving ? '저장하는 중…' : `내 보트로 저장 (${DRAWN_SAVE_COST}냥)`}</button>
    </>
  );
}

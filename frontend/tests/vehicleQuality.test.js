import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { qualityView } from '../src/vehicle/qualityView.js';

const base={schemaVersion:1,policyVersion:'vehicle-warnings-v1',mode:'GAME_DESIGN',status:'OK',codes:[]};
test('warning, unknown, technical nonexecution and legacy remain different',()=>{
  assert.equal(qualityView(base).label,'측정 항목의 경고 없음');
  assert.equal(qualityView({...base,status:'WARNING',codes:['VERY_THIN_BOUNDS']}).status,'WARNING');
  assert.equal(qualityView({...base,status:'NOT_RUN',codes:['REQUIRED_VALIDATION_FAILED']}).status,'NOT_RUN');
  assert.equal(qualityView({...base,mode:'LEGACY',status:'NOT_APPLICABLE',codes:['LEGACY_POLICY']}).status,'NOT_APPLICABLE');
  for(const value of [null,{}, {...base,policyVersion:'future'}, {...base,status:'passed'}, {...base,codes:null}, {...base,mode:{}}, {...base,status:'WARNING'}]) assert.equal(qualityView(value).status,'UNAVAILABLE');
});
test('actual summary renders known observations and never raw model/metadata HTML',async()=>{
  const vite=await createServer({server:{middlewareMode:true},appType:'custom',logLevel:'silent'});
  try {
    const {VehicleQualitySummary}=await vite.ssrLoadModule('/src/components/VehicleQualityPanel.jsx');
    const html=renderToStaticMarkup(React.createElement(VehicleQualitySummary,{report:{...base,status:'WARNING',codes:['SEAT_FAR_FROM_BOUNDS','__proto__','<img src=x onerror=alert(1)>']}}));
    assert.match(html,/확인할 경고 있음/); assert.match(html,/측정하지 않았습니다/); assert.match(html,/저장은 가능합니다/);
    assert.doesNotMatch(html,/<img|onerror=|품질 합격|원본과 같습니다/);
    const bad=renderToStaticMarkup(React.createElement(VehicleQualitySummary,{report:{mode:{bad:true}}}));
    assert.match(bad,/확인 불가/);
    const archive=renderToStaticMarkup(React.createElement(VehicleQualitySummary,{report:{...base,source:'ARCHIVED_SERVER_MEASUREMENTS'}}));
    assert.match(archive,/파일을 새로 검사한 결과는 아닙니다/);
    const edited=renderToStaticMarkup(React.createElement(VehicleQualitySummary,{title:'저장 외형 수정본 검사',report:{...base,source:'SAVED_VISUAL',status:'UNAVAILABLE',codes:['VISUAL_EDITS_NOT_INSPECTED']}}));
    assert.match(edited,/저장 외형 수정본 검사: 확인 불가/);
    assert.match(edited,/외형/);
    assert.doesNotMatch(edited,/측정 항목의 경고 없음|수정본 검사: 통과/);
    const {AiFailure}=await vite.ssrLoadModule('/src/components/AiGenerationView.jsx');
    const failure=renderToStaticMarkup(React.createElement(AiFailure,{job:{status:'FAILED',mode:'GAME_DESIGN',errorCode:'GLB_VALIDATION_FAILED',artifact:{validationReport:{qualityWarnings:{...base,status:'NOT_RUN',codes:['REQUIRED_VALIDATION_FAILED']}}}}}));
    assert.match(failure,/미실행/);
  } finally {await vite.close();}
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import postcss from 'postcss';

const source=readFileSync(new URL('../src/constructionGame.js',import.meta.url),'utf8');
const markup=source.split('root.innerHTML = `')[1].split('`;')[0];
const css=readFileSync(new URL('../src/constructionLab.css',import.meta.url),'utf8');

test('건설 패널은 다음 행동과 자재를 숙련도보다 먼저 안내하고 기존 조작 연결을 유지한다',()=>{
  const sections=['id="stages"','id="objective"','id="lab-material-card"','id="stats"','id="actions"','class="lab-mastery"'];
  const positions=sections.map(id=>markup.indexOf(id));
  positions.forEach((position,i)=>{assert.ok(position>=0,sections[i]);if(i)assert.ok(position>positions[i-1]);});
  const ids=[...markup.matchAll(/\bid="([^"]+)"/g)].map(([,id])=>id);
  assert.equal(ids.length,new Set(ids).size,'같은 ID가 중복되면 작업 안내가 잘못 갱신된다');
  for(const key of ['KeyW','KeyA','KeyS','KeyD','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','KeyR','KeyF'])assert.match(markup,new RegExp(`data-key="${key}"`));
  assert.match(markup,/<details class="lab-touch"><summary>화면 조작 버튼<\/summary>[\s\S]*?<\/details>/);
  assert.match(markup,/id="objective" aria-live="polite"/);
});

test('숫자 진행률은 진행 막대와 같은 값이며 완료 화면에서는 작업 정보가 사라진다',()=>{
  assert.match(source,/const progressPercent=Math\.round\(task\.progress\*100\)/);
  assert.match(source,/setAttribute\('aria-valuenow',String\(progressPercent\)\)/);
  assert.match(source,/\$\('lab-progress-value'\)\.textContent=`\$\{progressPercent\}%`/);
  assert.match(source,/aria-current="step"/);
  const hiddenSelectors=[];
  postcss.parse(css).walkRules(rule=>{
    if(rule.nodes.some(node=>node.prop==='display'&&node.value==='none'))hiddenSelectors.push(...rule.selectors);
  });
  for(const name of ['lab-mission','lab-task-card','lab-mastery','lab-reward-note','lab-touch'])assert.ok(hiddenSelectors.includes(`.construction-game.is-complete .${name}`),name);
});

test('작은 화면은 게임과 패널을 세로로 배치하고 조작 버튼을 하단에 고정한다',()=>{
  let mobileActions=false,mobilePadding=false;
  postcss.parse(css).walkAtRules('media',media=>{
    if(media.params!=='(max-width:750px)')return;
    media.walkRules(rule=>{
      if(rule.selector==='.construction-game #actions'&&rule.nodes.some(node=>node.prop==='position'&&node.value==='fixed'))mobileActions=true;
      if(rule.selector==='.construction-game aside'&&rule.nodes.some(node=>node.prop==='padding'&&node.value.endsWith('94px')))mobilePadding=true;
    });
  });
  assert.ok(mobileActions,'좁은 화면에서 버튼을 찾으려고 패널 끝까지 스크롤하지 않아야 한다');
  assert.ok(mobilePadding,'고정 버튼이 마지막 설명을 가리지 않게 여백을 남긴다');
});

test('기본 패널은 한 화면으로 정리하고 긴 도움말과 크레인 화면은 별도로 둔다',()=>{
  const toolsStart=markup.indexOf('<details class="lab-panel-tools">');
  assert.ok(toolsStart>markup.indexOf('id="result"'));
  assert.ok(markup.indexOf('id="practice"')>toolsStart);
  assert.ok(markup.indexOf('class="lab-touch"')>toolsStart);
  assert.ok(markup.indexOf('id="crane-hud"')<markup.indexOf('<aside>'));
  const rules=[];postcss.parse(css).walkRules(rule=>rules.push(rule));
  assert.ok(rules.some(rule=>rule.selector==='.construction-game aside'&&rule.nodes.some(node=>node.prop==='overflow'&&node.value==='visible')));
  assert.ok(rules.some(rule=>rule.selector==='.construction-game .lab-tools-content'&&rule.nodes.some(node=>node.prop==='position'&&node.value==='absolute')));
  assert.match(source,/panelTools\.open=false;panelTools\.querySelector\('summary'\)\.focus\(\)/);
  assert.match(source,/root\.querySelector\('\.lab-panel-tools'\)\.open=false/);
});

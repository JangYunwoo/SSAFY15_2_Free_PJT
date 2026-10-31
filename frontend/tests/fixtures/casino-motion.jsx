import React, {useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import Dice3D from '../../src/components/casinoLounge/Dice3D.jsx';
import {ObsidianCard,ObsidianWheel} from '../../src/components/casinoLounge/ObsidianArt.jsx';
import {cardPose} from '../../src/components/casinoLounge/motion.js';
import '../../src/styles/casino-lounge.css';
import '../../src/styles/casino-obsidian.css';

function Study(){
  const [progress,setProgress]=useState(0),[playing,setPlaying]=useState(false),[number,setNumber]=useState(17),[dice,setDice]=useState([2,4,6]);
  const frame=useRef(null);
  useEffect(()=>{window.__casinoMotion={setProgress,setNumber,setDice,play:()=>{setProgress(0);setPlaying(true);}};},[]);
  useEffect(()=>{if(!playing)return;const start=performance.now();const tick=()=>{const t=Math.min(1,(performance.now()-start)/6000);setProgress(t);if(t===1)setPlaying(false);else frame.current=requestAnimationFrame(tick);};frame.current=requestAnimationFrame(tick);return()=>cancelAnimationFrame(frame.current);},[playing]);
  return <main className="casino-lounge" style={{fontFamily:'sans-serif'}}><header style={{display:'flex',gap:20,alignItems:'center',flexWrap:'wrap',marginBottom:20}}><h1>C · Obsidian motion</h1><button onClick={()=>{setProgress(0);setPlaying(true);}}>재생</button><button onClick={()=>{setPlaying(false);setProgress(1);}}>결과 빨리 보기</button><label>진행 <input data-testid="motion-scrub" type="range" min="0" max="1" step=".001" value={progress} onChange={e=>{setPlaying(false);setProgress(Number(e.target.value));}}/></label><output>{progress.toFixed(3)}</output><label>룰렛 <input type="number" min="0" max="36" value={number} onChange={e=>setNumber(Number(e.target.value))}/></label><span>지갑·추첨 없는 연출 검토 화면</span></header><div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(300px,1fr))',gap:24}}><section className="cl-felt"><h2>3D 주사위</h2><Dice3D dice={dice} progress={progress} roundId="study"/><p>{dice.join(' · ')}</p></section><section className="cl-felt"><h2>룰렛 궤적</h2><ObsidianWheel round={{id:'study',visible:{number}}} animating={progress<1} motionProgress={progress}/></section><section className="cl-felt"><h2>배분과 뒤집기</h2><div className="cl-card-row" style={{marginTop:85,justifyContent:'center'}}>{[12,24,37].map((value,i)=><ObsidianCard key={i} value={value} index={i} pose={cardPose(progress,i,3)}/>)}</div></section></div></main>;
}
createRoot(document.getElementById('root')).render(<Study/>);

import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import CasinoLounge from '../../src/components/casinoLounge/CasinoLounge.jsx';
let finish;
const pending = new Promise(resolve => { finish = resolve; });
window.finishLoading = finish;
window.fetch = async input => {
  const result = await pending;
  if (result === 'error') return new Response(JSON.stringify({message:'연결 실패'}), {status:500});
  const path = new URL(input, location.href).pathname;
  const data = path.endsWith('/me') ? {player:{id:'fixture'}} : path.endsWith('/auth/csrf') ? {headerName:'X-CSRF',token:'fixture'} : {wallet:{balance:1000},history:{},activeRound:null,lastRound:null};
  return new Response(JSON.stringify(data), {headers:{'Content-Type':'application/json'}});
};
function Fixture() {
  const [open, setOpen] = useState(true);
  return open ? <CasinoLounge onClose={() => setOpen(false)} /> : <p data-closed>닫힘</p>;
}
createRoot(document.getElementById('root')).render(<Fixture />);

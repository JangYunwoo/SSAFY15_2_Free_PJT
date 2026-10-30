// 착지면 기준으로 하중의 수직 투영을 그린다. 화면 밖 하중도 가장자리 방향으로 안내한다.
export function craneMonitorLayout(cargo,goal,width=288,height=180) {
  const scale=Math.min((width-40)/9,(height-50)/5),cx=width/2,cy=height/2;
  const dx=cargo.x-goal.x,dz=cargo.z-goal.z;
  const rawX=cx+dx*scale,rawY=cy+dz*scale;
  return {cx,cy,scale,x:Math.max(15,Math.min(width-15,rawX)),y:Math.max(25,Math.min(height-15,rawY)),
    offscreen:rawX<15||rawX>width-15||rawY<25||rawY>height-15,dx,dz,clearance:cargo.height-goal.y,
    aligned:Math.hypot(dx,dz)<=.28};
}
export function drawCraneMonitor(ctx,cargo,goal) {
  const ratio=ctx.canvas.width/288,w=288,h=ctx.canvas.height/ratio,p=craneMonitorLayout(cargo,goal,w,h);
  ctx.save();ctx.scale(ratio,ratio);
  ctx.fillStyle='#172d29';ctx.fillRect(0,0,w,h);
  ctx.strokeStyle='#39564c';ctx.lineWidth=1;
  for(let x=p.cx%p.scale;x<w;x+=p.scale){ctx.beginPath();ctx.moveTo(x,22);ctx.lineTo(x,h);ctx.stroke();}
  for(let y=p.cy%p.scale;y<h;y+=p.scale){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(w,y);ctx.stroke();}
  ctx.fillStyle='#b5da87';ctx.beginPath();ctx.arc(p.cx,p.cy,.8*p.scale,0,Math.PI*2);ctx.fill();
  ctx.strokeStyle='#edffd2';ctx.lineWidth=2;ctx.beginPath();ctx.arc(p.cx,p.cy,.28*p.scale,0,Math.PI*2);ctx.stroke();
  ctx.setLineDash([4,4]);ctx.strokeStyle='#ffd984';ctx.beginPath();ctx.moveTo(p.cx,p.cy);ctx.lineTo(p.x,p.y);ctx.stroke();ctx.setLineDash([]);
  ctx.fillStyle=p.aligned?'#fff9b7':'#ff9e4d';ctx.fillRect(p.x-6,p.y-5,12,10);ctx.strokeStyle='#fff6dc';ctx.strokeRect(p.x-7,p.y-6,14,12);
  ctx.font='bold 11px sans-serif';ctx.textAlign='left';ctx.fillStyle='#e9efd3';ctx.fillText('위에서 본 정렬 · 주황: 자재 / 초록: 목표',8,15);
  ctx.font='11px sans-serif';ctx.fillText(p.offscreen?'자재가 화면 밖에 있어요 · 점선 방향으로 이동':`좌우 ${p.dx.toFixed(1)}m · 앞뒤 ${p.dz.toFixed(1)}m · 착지면 위 ${p.clearance.toFixed(1)}m`,8,h-5);
  ctx.restore();
}

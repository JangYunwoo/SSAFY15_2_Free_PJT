// 서버의 6초 완공 감상 구간 안에서 한 바퀴 회전한다. 화면 비율이 좁으면 더 멀리 잡는다.
export function completionCamera(elapsed,aspect=1,angle=0,scale=4) {
  const fraction=Math.max(0,Math.min(1,(elapsed-.55)/5.1));
  const phase=fraction*fraction*(3-2*fraction);
  const orbit=angle+phase*Math.PI*2;
  const radius=Math.max(9.5*scale,3.4*scale/(Math.tan(47*Math.PI/360)*Math.max(.25,aspect))*1.25);
  const y=scale*(4.6+.7*Math.sin(phase*Math.PI));
  return {x:Math.sin(orbit)*radius,y,z:-.65*scale+Math.cos(orbit)*radius,
    target:{x:0,y:scale*1.05,z:-.65*scale},phase};
}

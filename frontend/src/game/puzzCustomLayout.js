/**
 * Custom SVG layout adapter, adapted from Puzz's _buildCustomSlots/_buildPieces.
 * https://github.com/pburney/Puzz — MIT, Copyright (c) 2026 Paul Burney / Burney Web Services.
 * Full notice: /licenses/puzz-LICENSE.txt
 * Modified: DOM-free layout projection and centered pivots for game rotation.
 */
export function projectPuzzLayout(layout,frameWidth,offset={x:0,y:0}){
  const pb=layout.puzzleBox,sf=frameWidth/pb.w;
  return layout.pieces.map(lp=>{
    const center={x:lp.bbox.x+lp.bbox.w/2,y:lp.bbox.y+lp.bbox.h/2};
    return {id:lp.id,path:lp.path,
      targetX:offset.x+(center.x-pb.x)*sf,targetY:offset.y+(center.y-pb.y)*sf,
      width:lp.bbox.w*sf,height:lp.bbox.h*sf,
      pathTransform:`scale(${sf}) translate(${-center.x} ${-center.y})`};
  });
}

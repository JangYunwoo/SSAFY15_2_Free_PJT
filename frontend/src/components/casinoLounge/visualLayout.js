const corners=[[25,25],[75,25],[25,75],[75,75]];
export function dicePips(value){return ({1:[[50,50]],2:[[25,25],[75,75]],3:[[25,25],[50,50],[75,75]],4:corners,5:[...corners,[50,50]],6:[...corners,[25,50],[75,50]]})[value]||[];}
export function cardPips(rank){
  if(rank===12)return [[50,50]];
  const n=rank+2;
  if(n>10)return [];
  if(n<=3)return n===2?[[50,18],[50,82]]:[[50,18],[50,50],[50,82]];
  const base=[[25,18],[75,18],[25,82],[75,82]];
  if(n===4)return base;if(n===5)return [...base,[50,50]];
  if(n===6)return [...base,[25,50],[75,50]];
  if(n===7)return [...base,[25,50],[75,50],[50,34]];
  if(n===8)return [...base,[25,50],[75,50],[50,34],[50,66]];
  const rows=[18,39,61,82].flatMap(y=>[[25,y],[75,y]]);
  return n===9?[...rows,[50,50]]:[...rows,[50,29],[50,71]];
}

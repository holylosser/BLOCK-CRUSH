'use strict';
// Shared by the browser and the server's move replay.
const Sky = (() => {
  const shapes = [
    '111','11/11','10/10/11','1','11','1/1','1/1/1','1111','1/1/1/1',
    '11/10','11/01','10/11','01/11','111/010','010/111','10/11/10',
    '01/11/01','01/01/11','11/10/10','11/01/01','110/011','011/110',
    '111/111','11/11/11','111/111/111','11111','1/1/1/1/1','100/100/111',
    '001/001/111','111/100/100','111/001/001'
  ].map(s=>{
    const rows=s.split('/'), cells=[];
    rows.forEach((row,y)=>[...row].forEach((v,x)=>{if(v==='1') cells.push([x,y])}));
    return {w:rows[0].length,h:rows.length,cells};
  });
  function fits(board,p,x,y){
    return !!p && Number.isInteger(x) && Number.isInteger(y) && x>=0 && y>=0 &&
      x+p.w<=8 && y+p.h<=8 && p.cells.every(([i,j])=>!board[x+i+(y+j)*8]);
  }
  function possible(board,p){
    if(!p)return false;
    for(let i=0;i<64;i++)if(fits(board,p,i%8,i>>3))return true;
    return false;
  }
  function deal(g){
    function random(n){
      g.seed=(Math.imul(g.seed,1664525)+1013904223)>>>0;
      return Math.floor(g.seed/4294967296*n);
    }
    g.hand=Array.from({length:3},()=>({...shapes[random(shapes.length)],color:1+random(6)}));
    if(!g.hand.some(p=>possible(g.board,p))) {
      const options=shapes.filter(p=>possible(g.board,p));
      if(options.length)g.hand[0]={...options[random(options.length)],color:1+random(6)};
    }
  }
  function start(seed){
    return {seed,board:['00000000','01100000','01100022','00000020','33000444','03000000','00005500','00005500'].join('').split('').map(Number),
      hand:[0,1,2].map((id,i)=>({...shapes[id],color:[6,2,5][i]})),
      score:0,combo:0,lines:0,moves:0,over:false};
  }
  function play(g,slot,x,y){
    if(g.over||!Number.isInteger(slot)||slot<0||slot>2)return null;
    const p=g.hand[slot],b=g.board;
    if(!fits(b,p,x,y))return null;
    const added=p.cells.map(([i,j])=>x+i+(y+j)*8);
    added.forEach(i=>b[i]=p.color);
    const clear=new Set();
    let count=0;
    for(let i=0;i<8;i++){
      for(const step of [1,8]){
        const line=Array.from({length:8},(_,j)=>(step===1?8*i:i)+step*j);
        if(line.every(k=>b[k])){count++;line.forEach(k=>clear.add(k))}
      }
    }
    const removed=[...clear].map(i=>[i,b[i]]);
    clear.forEach(i=>b[i]=0);
    g.combo=count?g.combo+1:0;
    g.lines+=count;
    const points=added.length*5+count*100*(count+Math.min(4,Math.max(0,g.combo-1)));
    g.score+=points;
    g.moves++;
    g.hand[slot]=null;
    if(g.hand.every(p=>!p))deal(g);
    g.over=!g.hand.some(p=>possible(b,p));
    return {added,removed,points,count};
  }
  return {start,play,fits,possible};
})();
if(typeof module!=='undefined')module.exports=Sky;

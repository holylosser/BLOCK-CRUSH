'use strict';
const $=id=>document.getElementById(id);
const grid=$('grid'),tray=$('tray'),ghost=$('ghost'),panel=$('panel'),content=$('content');
const cells=Array.from({length:64},(_,i)=>{
  const el=document.createElement('div');el.className='cell';el.dataset.i=i;grid.append(el);return el;
});
const slots=[0,1,2].map(i=>{
  const el=document.createElement('button');el.className='slot';tray.append(el);
  el.onpointerdown=e=>begin(e,i);
  el.onclick=e=>{if(e.detail===0)select(i)};
  return el;
});
let g,selected=-1,drag,frameId,preview=[],cursor=0,movesLog=[],online=false,user=null,run=null;
let best=0,serverAvailable=false,saving=false,finished=false,mode='local';
const fmt=n=>n.toLocaleString('en-US');
const randomSeed=()=>crypto.getRandomValues(new Uint32Array(1))[0];
function read(key,fallback){try{return JSON.parse(localStorage.getItem('sky.'+key))??fallback}catch{return fallback}}
function store(key,value){try{localStorage.setItem('sky.'+key,JSON.stringify(value))}catch{}}
function tile(color){const el=document.createElement('i');el.className='tile c'+color;return el}
function shape(p,size){
  const el=document.createElement('div');el.className='shape';
  el.style.gridTemplate='repeat('+p.h+', '+size+'px) / repeat('+p.w+', '+size+'px)';
  for(const [x,y] of p.cells){
    const block=tile(p.color);block.style.gridArea=(y+1)+' / '+(x+1);el.append(block);
  }
  return el;
}
function drawTray(){
  const width=Math.max(tray.clientWidth,tray.clientHeight);
  slots.forEach((el,i)=>{
    const p=g.hand[i];el.replaceChildren();el.className='slot';
    el.disabled=!Sky.possible(g.board,p);
    el.ariaLabel='Block '+(i+1);
    if(!p)return;
    const unit=Math.min(width*.072,width*.28/p.w,width*.221/p.h);
    el.append(shape(p,unit));
    el.ariaLabel+=': '+p.cells.map(([x,y])=>'row '+(y+1)+' column '+(x+1)).join(', ');
  });
}
function render(result){
  cells.forEach((cell,i)=>{
    const color=g.board[i];
    if(cell.dataset.color!=color){
      cell.replaceChildren();cell.dataset.color=color;
      if(color){
        const el=tile(color);cell.append(el);
        if(result)el.classList.add('place');
      }
    }
  });
  if(result){
    for(const [i,color] of result.removed){
      const el=tile(color);el.classList.add('burst');cells[i].append(el);setTimeout(()=>el.remove(),390);
    }
    if(result.count){
      const pop=document.createElement('div');pop.className='flying';
      pop.textContent=(g.combo>1?'Combo ×'+g.combo:result.count>1?'Multi-clear!':'Nice!')+' +'+fmt(result.points);
      $('frame').append(pop);setTimeout(()=>pop.remove(),930);
    }
    const lineText=g.lines+(g.lines===1?' line':' lines')+' cleared';
    $('hint').textContent=result.count?lineText+' • Keep going!':'+'+result.points+' points  •  '+lineText;
  }
  $('points').textContent=fmt(g.score);
  $('best').textContent=fmt(Math.max(best,g.score));
  drawTray();
}
function reset(seed=randomSeed(),id=null){
  cancel();g=Sky.start(seed);run=id;movesLog=[];finished=false;
  best=user?user.best:read('top',0);
  $('hint').textContent=id?'Ranked run • Clear rows and columns':'Drag a block onto the board';
  render();
}
function clearPreview(){
  for(const i of preview){cells[i].classList.remove('aim','bad');cells[i].querySelector('.marker')?.remove()}
  preview=[];
}
function aim(x,y){
  clearPreview();
  const p=g.hand[selected];if(!p)return;
  const ok=Sky.fits(g.board,p,x,y);
  for(const [dx,dy] of p.cells){
    const a=x+dx,b=y+dy;if(a<0||b<0||a>=8||b>=8)continue;
    const i=a+b*8;preview.push(i);cells[i].classList.add(ok?'aim':'bad');
    if(ok){const el=tile(p.color);el.classList.add('marker');cells[i].append(el)}
  }
}
function cancel(){
  cancelAnimationFrame(frameId);clearPreview();ghost.replaceChildren();drag=null;selected=-1;
  for(const el of slots)el.classList.remove('selected','drag');
}
function select(i){
  cancel();if(!g.hand[i]||slots[i].disabled||g.over)return;
  selected=i;slots[i].classList.add('selected');
  cursor=0;while(cursor<64&&!Sky.fits(g.board,g.hand[i],cursor%8,cursor>>3))cursor++;
  aim(cursor%8,cursor>>3);
  $('hint').textContent='Choose the top-left corner of the shape';
}
function place(x,y){
  const i=selected,result=Sky.play(g,i,x,y);
  if(!result){$('hint').textContent='Try a free space';return}
  movesLog.push([i,x,y]);cancel();render(result);
  if(!user){store('top',Math.max(best,g.score));store('game',g.over?null:g)}
  if(g.over||(user&&g.moves>=10000)){finish();return}
}
function begin(e,i){
  if(drag||g.over||!e.isPrimary||e.button!==0||slots[i].disabled)return;
  e.preventDefault();cancel();selected=i;
  const p=g.hand[i],rect=grid.getBoundingClientRect(),unit=rect.width/8;
  slots[i].setPointerCapture(e.pointerId);
  drag={id:e.pointerId,x:e.clientX,y:e.clientY,sx:e.clientX,sy:e.clientY,rect,unit,p,
    lift:e.pointerType==='touch'?unit*p.h/2+24:0,moving:false};
}
function position(){
  if(!drag)return;
  const {x,y,unit,p,rect,lift}=drag;
  const left=x-unit*p.w/2,top=y-unit*p.h/2-lift;
  ghost.style.transform='translate3d('+left+'px,'+top+'px,0)';
  const a=Math.round((left-rect.left)/unit),b=Math.round((top-rect.top)/unit);
  if(a!==drag.a||b!==drag.b){drag.a=a;drag.b=b;aim(a,b)}
}
window.addEventListener('pointermove',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  drag.x=e.clientX;drag.y=e.clientY;
  if(!drag.moving){
    if(Math.hypot(drag.x-drag.sx,drag.y-drag.sy)<5)return;
    drag.moving=true;ghost.append(shape(drag.p,drag.unit));slots[selected].classList.add('drag');
  }
  cancelAnimationFrame(frameId);frameId=requestAnimationFrame(position);
});
window.addEventListener('pointerup',e=>{
  if(!drag||drag.id!==e.pointerId)return;
  if(!drag.moving){select(selected);return}
  drag.x=e.clientX;drag.y=e.clientY;position();place(drag.a,drag.b);cancel();
});
window.addEventListener('pointercancel',cancel);
window.addEventListener('blur',cancel);
window.addEventListener('resize',()=>{cancel();drawTray()});
function target(e){
  if(selected<0||drag)return;
  const r=grid.getBoundingClientRect(),x=Math.floor(8*(e.clientX-r.left)/r.width),y=Math.floor(8*(e.clientY-r.top)/r.height);
  if(e.type==='click')place(x,y);else aim(x,y);
}
grid.onclick=target;grid.onpointermove=target;
window.onkeydown=e=>{
  if(panel.open||g.over||drag||e.ctrlKey||e.metaKey||e.altKey)return;
  if(['1','2','3'].includes(e.key))select(+e.key-1);
  if(e.key==='Escape'){if(selected>=0)cancel();else pause();return}
  if(selected<0)return;
  let x=cursor%8,y=cursor>>3;
  if(e.key.startsWith('Arrow')){
    e.preventDefault();x+=(e.key==='ArrowRight')-(e.key==='ArrowLeft');y+=(e.key==='ArrowDown')-(e.key==='ArrowUp');
    if(x>=0&&x<8&&y>=0&&y<8){cursor=x+8*y;aim(x,y)}
  }else if(e.key==='Enter'||e.key===' '){e.preventDefault();place(x,y)}
};
function openPanel(title){
  cancel();$('title').textContent=title;content.replaceChildren();
  $('close').hidden=g.over&&title==='Run complete';$('close').style.display=$('close').hidden?'none':'flex';
  if(!panel.open)panel.showModal();
}
function closePanel(){
  if(saving||$('title').textContent==='Run unavailable')return;
  if(g.over){endScreen();return}
  panel.close();
}
$('close').onclick=closePanel;
panel.oncancel=e=>{e.preventDefault();closePanel()};
function add(tag,text,style='',parent=content){
  const el=document.createElement(tag);el.textContent=text;el.className=style;parent.append(el);return el;
}
function button(text,fn,style=''){
  const el=add('button',text,style);el.onclick=fn;return el;
}
function note(text){return add('p',text,'note')}
function warn(text){return add('p',text,'error')}
$('guide').onclick=()=>{
  openPanel('How to play');
  add('p','Drag a block or select it and tap its top-left position. Fill any row or column to clear it.');
  add('p','Try the orange bar in the gap on row five. Clear lines on consecutive moves for a combo.');
  add('p','Use all three blocks for a new set. The run ends when no remaining block fits.');
  note('Keyboard • 1–3 to select, arrows to move, Enter to place, Esc to cancel or pause.');
  button('Got it',closePanel,'primary');
};
function pause(){
  openPanel('Paused');add('p',fmt(g.score)+' points • '+g.lines+(g.lines===1?' line':' lines'));
  button('Resume',closePanel,'primary');
  if(g.moves)button('Finish & save',finish);
  button('Restart',()=>confirmNew('Restart this run?',newGame),'link');
}
$('stop').onclick=pause;
function confirmNew(title,fn){
  openPanel(title);note('Your current board will be replaced.');
  button('Continue',fn,'primary');button('Cancel',closePanel);
}
async function api(path,data){
  const r=await fetch('/api/'+path,{method:data?'POST':'GET',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(13000)});
  if(!r.headers.get('Content-Type')?.includes('application/json'))throw Error('Start the included server to use accounts.');
  const body=await r.json();if(!r.ok)throw Error(body.error||'Please try again.');return body;
}
async function newGame(){
  if(saving)return;
  if(!user){store('game',null);reset();panel.close();return}
  openPanel('Starting run');saving=true;note('Getting a fresh board…');
  try{
    const data=await api('start',{});reset(data.seed,data.id);panel.close();
  }catch(err){g.over=true;openPanel('Run unavailable');warn(err.message);button('Retry',newGame);button('Log out',logout)}
  finally{saving=false}
}
let statusText='';
async function finish(){
  if(saving)return;
  g.over=true;statusText='';openPanel('Saving score');
  if(user){
    saving=true;
    try{
      const data=await api('finish',{id:run,moves:movesLog});user.best=Math.max(user.best,data.score);
      statusText='Score saved to the global leaderboard.';finished=true;
    }catch(err){statusText='Score not saved. '+err.message}finally{saving=false}
  }else{
    store('game',null);
    const scores=read('scores',[]);scores.push({name:'Guest',score:g.score,date:new Date().toLocaleDateString()});
    store('scores',scores.sort((a,b)=>b.score-a.score).slice(0,20));finished=true;statusText='Saved on this device.';
  }
  endScreen();
}
function endScreen(){
  openPanel('Run complete');add('strong',fmt(g.score)+' points');
  add('p',g.moves+(g.moves===1?' move • ':' moves • ')+g.lines+(g.lines===1?' line':' lines'));if(g.score>best)add('p','New personal best!');
  note(statusText);if(!finished)button('Retry saving',finish);
  button('Play again',newGame,'primary');button('Leaderboard',ranks);
  if(user)button('Log out',logout,'link');
}
async function ranks(){
  openPanel('Leaderboard');
  const global=mode==='global'&&online;
  note(global?'Global • Best run per player':'On this device • Guest runs');
  const list=add('div','Loading…');list.id='results';
  if(online)button(global?'View local scores':'View global scores',()=>{mode=global?'local':'global';ranks()},'link');
  button(g.over?'Back':'Resume',closePanel,'primary');
  try{
    const rows=global?await api('ranks'):read('scores',[]);list.textContent='';
    if(!rows.length)add('p','Finish a run to claim the first spot.','',list);
    rows.forEach((row,i)=>{
      const item=add('div','','row',list);add('span','#'+(i+1),'',item);
      add('span',row.date?'Guest • '+row.date:row.name,'',item);add('b',fmt(row.score),'',item);
    });
  }catch{list.textContent='Leaderboard unavailable. Try again shortly.'}
}
$('rank').onclick=ranks;
function login(signup=false){
  openPanel(signup?'Create account':'Log in');
  if(!online)note(serverAvailable?'Add your Supabase settings on the server to enable accounts.':'Offline play is ready. Start the included server with Supabase to enable accounts.');
  else note('Play ranked runs and save your best score.');
  const form=add('form','');
  function field(label,type,auto){
    const el=add('input','','',add('label',label,'',form));
    el.type=type;el.autocomplete=auto;el.required=true;el.disabled=!online;return el;
  }
  const alias=signup?field('Public nickname','text','nickname'):null;
  if(alias){alias.pattern='[A-Za-z0-9_]{3,16}';alias.placeholder='3–16 letters, digits or underscores'}
  const email=field('Email','email','email'),password=field('Password','password',signup?'new-password':'current-password');
  if(signup){password.minLength=12;password.placeholder='At least 12 characters'}
  const submit=add('button',signup?'Sign up':'Log in','primary',form);submit.disabled=!online;
  const msg=warn('');
  form.onsubmit=async e=>{
    e.preventDefault();if(!online||saving)return;
    saving=true;submit.disabled=true;msg.textContent='';
    try{
      const data=await api(signup?'signup':'login',{email:email.value.trim(),password:password.value,name:alias?.value});
      if(data.confirm){openPanel('Check your email');note('Confirm your address if requested, then log in.');button('Log in',()=>login(),'primary');return}
      user=data;updateAccount();saving=false;await newGame();
    }catch(err){msg.textContent=err.message}finally{password.value='';saving=false;submit.disabled=false}
  };
  if(online)button(signup?'Already registered? Log in':'Create account',()=>{if(!saving)login(!signup)},'link');
  button('Continue as guest',closePanel);
}
function updateAccount(){$('name').textContent=user?.name||'Log in'}
async function logout(){
  if(saving)return;saving=true;
  try{await api('logout',{});user=null;updateAccount();guest();panel.close()}
  catch{warn('Could not log out. Check your connection and retry.')}finally{saving=false}
}
$('account').onclick=()=>{
  if(user){openPanel('Your account');add('p',user.name);note('Logging out ends the current run.');button('Log out',logout,'primary');button('Back',closePanel)}
  else login();
};
function guest(){
  reset();const saved=read('game',null);
  if(saved?.board?.length===64&&saved?.hand?.length===3&&!saved.over){g=saved;render();$('hint').textContent='Guest run resumed'}
}
guest();
if(location.protocol!=='file:'&&location.hash)window.history.replaceState(null,'',location.pathname+location.search);
if(location.protocol!=='file:')api('session').then(data=>{
  serverAvailable=true;online=data.enabled;mode=online?'global':'local';
  if(data.user){user=data.user;updateAccount();newGame()}
  else if(location.pathname==='/login'||panel.open&&$('title').textContent==='Log in')login();
}).catch(()=>{});

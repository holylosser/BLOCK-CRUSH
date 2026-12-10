// Lightweight UI event harness. No browser or external test packages needed.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
class Element{
  constructor(){
    this.children=[];this.style={};this.dataset={};this.clientWidth=400;this.clientHeight=100;
    this.classList={add(){},remove(){}};
  }
  append(el){this.children.push(el)}
  replaceChildren(){this.children=[]}
  getBoundingClientRect(){return {left:0,top:0,width:400,height:400}}
  setPointerCapture(){}
  querySelector(){return null}
  showModal(){this.open=true}
  close(){this.open=false}
  remove(){}
}
function game(values=new Map()){
  const ids={},events={};
  const get=id=>ids[id]??=new Element();
  const context=vm.createContext({
    crypto,location:{protocol:'file:'},document:{getElementById:get,createElement:()=>new Element()},
    window:{addEventListener:(k,fn)=>events[k]=fn},localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)},
    requestAnimationFrame:f=>f(),cancelAnimationFrame(){},setTimeout(){}
  });
  for(const script of ['engine','app'])vm.runInContext(fs.readFileSync(__dirname+'/../public/'+script+'.js','utf8'),context);
  return {get,events,keys:key=>context.window.onkeydown({key,preventDefault(){}})};
}
const pointer={pointerId:1,isPrimary:true,pointerType:'mouse',button:0,clientX:60,clientY:480,preventDefault(){}};
test('mouse and touch drags both clear the opening row',()=>{
  for(const pointerType of ['mouse','touch']){
    const {get,events}=game();
    get('tray').children[0].onpointerdown({...pointer,pointerType});
    const drop={...pointer,pointerType,clientX:175,clientY:pointerType==='touch'?274:225};
    events.pointermove(drop);events.pointerup(drop);
    assert.equal(get('points').textContent,'115');
  }
});
test('tap, restore a guest game, use keyboard, finish, see local score',()=>{
  const values=new Map();
  const {get,events}=game(values);
  get('tray').children[0].onpointerdown(pointer);events.pointerup(pointer);
  get('grid').onclick({type:'click',clientX:125,clientY:225});
  const next=game(values);
  assert.equal(next.get('points').textContent,'115');
  next.keys('2');next.keys('Enter');assert.equal(next.get('points').textContent,'135');
  next.get('stop').onclick();
  next.get('content').children.find(e=>e.textContent==='Finish & save').onclick();
  assert.equal(next.get('title').textContent,'Run complete');
  assert.equal(JSON.parse(values.get('sky.scores'))[0].score,135);
});

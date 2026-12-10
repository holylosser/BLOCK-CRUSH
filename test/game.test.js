const {test}=require('node:test');
const assert=require('node:assert/strict');
const {replay,createGameServer}=require('../server');
const Sky=require('../public/engine');

test('starter move fills the gap and clears row five',()=>{
  const g=Sky.start(40);
  const result=Sky.play(g,0,2,4);
  assert.equal(result.count,1);assert.equal(g.score,115);
  assert.deepEqual(g.board.slice(32,40),Array(8).fill(0));
  assert.equal(Sky.play(g,0,2,4),null);
});
test('crossing clears count each line and remove the intersection once',()=>{
  const g=Sky.start(1);g.board.fill(0);
  for(let i=1;i<8;i++)g.board[i*8]=1;
  for(let i=3;i<8;i++)g.board[i]=1;
  const result=Sky.play(g,0,0,0);
  assert.equal(result.count,2);assert.equal(result.removed.length,15);
  assert.equal(g.score,415);assert.ok(g.board.every(v=>!v));
  g.board.fill(1,2,8);
  assert.equal(Sky.play(g,1,0,0).points,220);
  assert.equal(g.combo,2);
});
test('illegal moves do not change the board or score',()=>{
  const g=Sky.start(55),snapshot=structuredClone(g);
  for(const m of [[0,7,0],[1,1,1],[2,-1,0],[2,2,0.5],[4,0,0]]){
    assert.equal(Sky.play(g,...m),null);assert.deepEqual(snapshot,g);
  }
});
test('game over when remaining pieces cannot fit',()=>{
  const g=Sky.start(9);
  g.board=g.board.map((_,i)=>(i+(i>>3))%2);
  g.board.fill(0,0,3);Sky.play(g,0,0,0);assert.equal(g.over,true);
});
test('100 different games replay exactly from their moves',()=>{
  for(let seed=1;seed<=100;seed++){
    const g=Sky.start(seed),moves=[];
    while(!g.over&&moves.length<150){
      const slot=g.hand.findIndex(p=>Sky.possible(g.board,p));
      assert.ok(slot>=0);
      const xy=g.board.findIndex((_,i)=>Sky.fits(g.board,g.hand[slot],i%8,i>>3));
      const move=[slot,xy%8,xy>>3];moves.push(move);Sky.play(g,...move);
    }
    assert.equal(replay(seed,moves),g.score);
  }
});
test('guest server serves the game without configuration',async t=>{
  const srv=createGameServer({});await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
  const site='http://127.0.0.1:'+srv.address().port;
  for(const path of ['/','/login','/engine.js','/game.css','/app.js','/sky.svg','/Nunito_700Bold.ttf']){
    assert.equal((await fetch(site+path)).status,200);
  }
  assert.deepEqual(await (await fetch(site+'/api/session')).json(),{enabled:false,user:null});
});
test('simulated Supabase signup, login, ranking, saving and logout',async t=>{
  const origin='https://example.org',rows=[];
  const stub=async(url,opts)=>{
    const route=new URL(url).pathname;
    const body=opts.body?JSON.parse(opts.body):{};
    if(route==='/auth/v1/signup')return Response.json({id:'demo'});
    if(route==='/auth/v1/token')return Response.json({user:{id:'demo',user_metadata:{nickname:'Pilot'}},access_token:'mock',expires_in:3600});
    if(route==='/rest/v1/sky_scores')return Response.json(rows);
    if(route==='/rest/v1/rpc/sky_record'){
      rows.push({name:body.p_name,score:body.p_score});return new Response(null,{status:204});
    }
    throw Error('Unexpected endpoint');
  };
  const srv=createGameServer({APP_ORIGIN:origin,SUPABASE_URL:'https://demo.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_example',SUPABASE_SECRET_KEY:'sb_secret_example'},stub);
  await new Promise(r=>srv.listen(0,'127.0.0.1',r));t.after(()=>srv.close());
  let cookie='';
  async function api(path,body){
    const r=await fetch('http://127.0.0.1:'+srv.address().port+'/api/'+path,{method:body?'POST':'GET',headers:{origin,cookie,'Content-Type':'application/json'},body:JSON.stringify(body)});
    assert.equal(r.status,200);
    if(r.headers.has('set-cookie')){
      const c=r.headers.get('set-cookie');assert.match(c,/HttpOnly/);assert.match(c,/Secure/);cookie=c.split(';')[0];
    }
    return r.json();
  }
  const credentials={email:'test@example.com',password:'fictional-test-only',name:'Pilot'};
  assert.deepEqual(await api('signup',credentials),{confirm:true});
  assert.equal((await api('login',credentials)).name,'Pilot');
  const {id}=await api('start',{});
  assert.equal((await api('finish',{id,moves:[[0,2,4]]})).score,115);
  assert.deepEqual(await api('ranks'),[{name:'Pilot',score:115}]);
  assert.equal((await api('session')).user.best,115);
  await api('logout',{});assert.equal((await api('session')).user,null);
});

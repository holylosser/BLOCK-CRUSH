'use strict';
const http=require('node:http');
const {randomBytes,randomUUID,randomInt}=require('node:crypto');
const fs=require('node:fs');
const Sky=require('./public/engine.js');
const types={'index.html':'text/html; charset=utf-8','engine.js':'text/javascript','app.js':'text/javascript','game.css':'text/css','sky.svg':'image/svg+xml','Nunito_700Bold.ttf':'font/ttf','OFL.txt':'text/plain'};
const files=new Map(Object.entries(types).map(([name,type])=>['/'+name,{type,data:fs.readFileSync(__dirname+'/public/'+name)}]));
const nickname=/^[A-Za-z0-9_]{3,16}$/;
function fail(code,message){throw Object.assign(new Error(message),{httpCode:code})}
function replay(seed,moves){
  if(!Array.isArray(moves)||!moves.length||moves.length>10000)fail(400,'Invalid run length.');
  const state=Sky.start(seed);
  for(const m of moves){
    if(!Array.isArray(m)||m.length!==3||!Sky.play(state,...m))fail(400,'Invalid move.');
  }
  return state.score;
}
async function parse(req){
  let size=0,parts=[];
  for await(const part of req){
    size+=part.length;if(size>100000)fail(413,'Request too large.');
    parts.push(part);
  }
  try{
    const data=JSON.parse(Buffer.concat(parts));
    if(data&&typeof data==='object'&&!Array.isArray(data))return data;
  }catch{}
  fail(400,'Invalid request.');
}
function createGameServer(env=process.env,transport=fetch){
  const url=env.SUPABASE_URL?.replace(/\/$/,'');
  const pub=env.SUPABASE_PUBLISHABLE_KEY,secret=env.SUPABASE_SECRET_KEY;
  const enabled=!!(url&&pub&&secret);
  if(enabled&&(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url)||!pub.startsWith('sb_publishable_')||!secret.startsWith('sb_secret_')))throw Error('Check Supabase project URL and key types.');
  const origin=env.APP_ORIGIN||'http://localhost:'+(env.PORT||3000);
  const secure=origin.startsWith('https://');
  if(!secure&&!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin))throw Error('Use an HTTPS origin for deployment.');
  const sessions=new Map(),limits=new Map();
  const cookieName=secure?'__Host-sky':'sky';
  function cookie(res,id,seconds){
    res.setHeader('Set-Cookie',cookieName+'='+id+'; HttpOnly; Path=/; SameSite=Lax; Max-Age='+seconds+(secure?'; Secure':''));
  }
  const gc=setInterval(()=>{
    for(const map of [sessions,limits])for(const [id,v] of map)if(v.expires<Date.now())map.delete(id);
  },60000);gc.unref();
  async function request(path,data,auth=false){
    const r=await transport(url+path,{method:data?'POST':'GET',redirect:'error',
      headers:{apikey:auth?pub:secret,'Content-Type':'application/json'},
      body:data?JSON.stringify(data):undefined,signal:AbortSignal.timeout(5500)});
    if(!r.ok){
      if(r.status===429)fail(429,'Too many requests. Please wait a few minutes.');
      if(auth&&r.status<500)fail(400,'Check your email, password and email confirmation.');
      fail(502,'Database unavailable. Check the server configuration.');
    }
    const text=await r.text();return text?JSON.parse(text):null;
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'");
    function send(result,code=200){res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(result))}
    try{
      const path=req.url.split('?')[0],route=req.method+' '+path;
      const file=files.get(path==='/'||path==='/login'?'/index.html':path);
      if(file&&req.method==='GET'){res.writeHead(200,{'Content-Type':file.type});return res.end(file.data)}
      const sid=req.headers.cookie?.split(/;\s*/).find(s=>s.startsWith(cookieName+'='))?.slice(cookieName.length+1);
      let s=sessions.get(sid);
      if(s&&s.expires<=Date.now()){sessions.delete(sid);s=null}
      if(route==='GET /api/session')return send({enabled,user:s?.profile||null});
      if(!enabled)fail(503,'Guest mode only.');
      if(route==='GET /api/ranks')return send(await request('/rest/v1/sky_scores?select=name,score&order=score.desc,achieved.asc,player.asc&limit=50'));
      if(req.method!=='POST'||req.headers.origin!==origin||req.headers['content-type']!=='application/json')fail(403,'Use the configured app address.');
      const body=await parse(req);
      if(route==='POST /api/logout'){sessions.delete(sid);cookie(res,'',0);return send({})}
      if(route==='POST /api/login'||route==='POST /api/signup'){
        const ip=req.socket.remoteAddress;
        let limit=limits.get(ip);
        if(!limit||limit.expires<=Date.now()){limit={count:0,expires:Date.now()+60000};limits.set(ip,limit)}
        if(++limit.count>15)fail(429,'Please wait one minute.');
        const {email,password,name}=body;
        const signup=path.endsWith('signup');
        if(typeof email!=='string'||!email.includes('@')||email.length>254||typeof password!=='string'||!password||Buffer.byteLength(password)>72)fail(400,'Enter an email and a password up to 72 bytes.');
        if(signup&&(password.length<12||typeof name!=='string'||!nickname.test(name)))fail(400,'Use a valid nickname and at least 12 password characters.');
        const data=signup?await request('/auth/v1/signup',{email,password,data:{nickname:name}},true)
          :await request('/auth/v1/token?grant_type=password',{email,password},true);
        if(signup&&!data.access_token)return send({confirm:true});
        if(!data.access_token||!data.user?.id)fail(401,'Log in again.');
        const uid=data.user.id,alias=data.user.user_metadata?.nickname;
        const rows=await request('/rest/v1/sky_scores?select=score&player=eq.'+encodeURIComponent(uid)+'&limit=1');
        const profile={name:typeof alias==='string'&&nickname.test(alias)?alias:'Pilot',best:rows[0]?.score||0};
        const id=randomBytes(32).toString('hex'),seconds=Math.min(data.expires_in||3600,3600);
        sessions.delete(sid);sessions.set(id,{uid,profile,expires:Date.now()+seconds*1000});
        cookie(res,id,seconds);return send(profile);
      }
      if(!s)fail(401,'Session expired. Log out and sign in again.');
      if(route==='POST /api/start'){
        s.run={id:randomUUID(),seed:randomInt(2**32)};return send(s.run);
      }
      if(route==='POST /api/finish'){
        const run=s.run;
        if(!run||body.id!==run.id)fail(409,'This run is no longer active.');
        if(run.result)return send(run.result);
        if(run.busy)fail(409,'Already saving. Please retry.');
        const score=replay(run.seed,body.moves);
        run.busy=true;
        try{
          await request('/rest/v1/rpc/sky_record',{p_player:s.uid,p_name:s.profile.name,p_score:score});
          s.profile.best=Math.max(score,s.profile.best);
          run.result={score};return send(run.result);
        }finally{run.busy=false}
      }
      fail(404,'Unknown action.');
    }catch(err){send({error:err.httpCode?err.message:'Service unavailable. Please try again.'},err.httpCode||503)}
  });
  server.on('close',()=>clearInterval(gc));return server;
}
module.exports={createGameServer,replay};
if(require.main===module){
  if(fs.existsSync(__dirname+'/.env'))process.loadEnvFile(__dirname+'/.env');
  const port=Number(process.env.PORT||3000),origin=process.env.APP_ORIGIN||'http://localhost:'+port;
  createGameServer().listen(port,origin.startsWith('https://')?'0.0.0.0':'127.0.0.1',()=>console.log('SkyStack • '+origin));
}

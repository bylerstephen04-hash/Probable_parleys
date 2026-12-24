// Simulated feeds: no network, no real odds.
import assert from 'node:assert';import fs from 'node:fs';import {createRequire} from 'node:module';import {refresh as run} from '../lib/refresh.mjs';
const rd=f=>JSON.parse(fs.readFileSync(new URL('../test/'+f,import.meta.url)));const seed={data:rd('data.json'),props:rd('props.json')};const refresh=o=>run({seed,...o});const T=seed.data.teams,G=seed.data.games;
const mem={};const store={get:async(k,o)=>mem[k]==null?null:o?.type==='json'?JSON.parse(mem[k]):mem[k],setJSON:async(k,v)=>{mem[k]=JSON.stringify(v)}};
const esp=a=>({WAS:'WSH'})[a]||a,full=a=>'City '+T[a].name;let done={},calls=[],broken={},bad=false;
const s=n=>(n>0?'+':'')+n;
const prevBoard=()=>({season:{year:2026,type:2},week:{number:15},events:[{id:'old',date:'2026-12-20T18:00Z',competitions:[{status:{type:{completed:true}},competitors:[{homeAway:'home',score:'20',team:{id:'TB',abbreviation:'TB',displayName:'x'}},{homeAway:'away',score:'32',team:{id:'NO',abbreviation:'NO',displayName:'y'}}]}]}]});let stale=false;
const board=()=>({season:{year:2026,type:2},week:{number:16},events:G.map((g,i)=>({id:'e'+i,date:g.kickoff,competitions:[{status:{type:{completed:!!done[g.id]}},competitors:[['home',g.home,1],['away',g.away,0]].map(([ha,t,k])=>({homeAway:ha,score:String(done[g.id]?.[k]??0),team:{id:t,abbreviation:esp(t),displayName:full(t)},leaders:[{name:'passingYards',leaders:[{athlete:{displayName:t+' Passer'}}]}]})),odds:[{provider:{name:'DraftKings'},overUnder:g.total,pointSpread:{home:{close:{line:s(g.spread),odds:s(g.spreadPx[1])}},away:{close:{line:s(-g.spread),odds:s(g.spreadPx[0])}}},total:{over:{close:{line:'o'+g.total,odds:s(g.totalPx[0])}},under:{close:{line:'u'+g.total,odds:s(g.totalPx[1])}}},moneyline:{home:{close:{odds:bad&&i===3?'-9000':s(g.ml[1])}},away:{close:{odds:s(g.ml[0])}}}}]}]}))});
const st=(k,v)=>({name:k,type:k.toLowerCase(),value:v});
const stand=()=>({children:[{standings:{entries:Object.entries(T).map(([a,t])=>({team:{abbreviation:esp(a),name:t.name},stats:[st('wins',t.w),st('losses',t.l),st('ties',t.t),st('pointsFor',t.pf),st('pointsAgainst',t.pa)]}))}}]});
const inj=()=>({injuries:[{injuries:[{status:'Out',athlete:{displayName:'PHI Passer',position:{abbreviation:'QB'}},details:{type:'Ankle'}},{status:'Questionable',athlete:{displayName:'JAX Passer',position:{abbreviation:'QB'}},details:{type:'Concussion'}},{status:'Questionable',athlete:{displayName:'Nico Collins'},details:{type:'Knee'}}]}]});
const ro={HOU:[['Nico Collins','12'],['C.J. Stroud','7'],['Marvin Harrison Jr.','18']],PHI:[['DeVonta Smith','6']]};
const mk=(key,o)=>({key,outcomes:o}),pr=(n,p,l,a,b)=>[{name:'Over',description:n,point:l,price:a},{name:'Under',description:n,point:l,price:b}];
globalThis.fetch=async u=>{u=String(u);calls.push(u);for(const k in broken)if(u.includes(k))return{ok:false,status:503};
 const j=u.includes('scoreboard')?(stale&&!u.includes('week=16')?prevBoard():board()):u.includes('/standings')?stand():u.includes('/injuries')?inj():/teams\/(\w+)\/roster/.test(u)?{athletes:[{items:(ro[u.match(/teams\/(\w+)/)[1]]||[]).map(([d,n])=>({displayName:d,jersey:n}))}]}
 :u.includes('/events?')?G.map((g,i)=>({id:'o'+i,home_team:full(g.home),away_team:full(g.away)}))
 :/events\/o0\/odds/.test(u)?{bookmakers:[['DraftKings',56.5,-110,-120],['FanDuel',58.5,-114,-114]].map(([t,l,a,b])=>({title:t,markets:[mk('player_reception_yds',[...pr('Nico Collins',0,l,a,b),...pr('Marvin Harrison Jr',0,28.5,-113,-113),...pr('Ghost Player',0,20.5,-110,-110)]),mk('player_anytime_td',[{name:'Yes',description:'C.J. Stroud',price:550}])]}))}
 :/events\/o\d+\/odds/.test(u)?{bookmakers:[]}
 :u.includes('/odds?')?G.map(g=>({home_team:full(g.home),away_team:full(g.away),bookmakers:[{key:'fanduel',title:'FanDuel',markets:[mk('h2h',[{name:full(g.home),price:g.ml[1]},{name:full(g.away),price:g.ml[0]}]),mk('spreads',[{name:full(g.home),price:-110,point:g.spread},{name:full(g.away),price:-110,point:-g.spread}]),mk('totals',[{name:'Over',price:-110,point:g.total+1},{name:'Under',price:-110,point:g.total+1}])]}]}))
 :u.includes('summary')?{boxscore:{players:[{statistics:[{name:'receiving',labels:['REC','YDS','AVG','TD'],athletes:[{athlete:{displayName:'Marvin Harrison Jr.'},stats:['4','61','15','1']}]}]}]}}:null;
 return{ok:true,json:async()=>JSON.parse(JSON.stringify(j))}};
const log=()=>{};const t0=Date.parse('2026-12-23T00:00Z');
// 1. free mode
let r=await refresh({store,now:t0,log});assert.equal(r.data.games.length,16);let phi=r.data.games[0];assert.equal(phi.spread,7);assert.deepEqual(phi.ml,[-360,288]);assert.equal(phi.openSpread,6.5);assert.equal(phi.adj.home,-2.5);assert(r.data.games.find(g=>g.id==='JAX@DAL').unsettled);assert.equal(r.history.length,0);assert.equal(r.props.rows.length,164);assert(r.props.rows.find(x=>x.player==='Nico Collins').flag.includes('questionable'));assert(!calls.some(c=>c.includes('odds-api')));assert(r.data.games.find(g=>g.id==='WAS@MIN'));
// 1b. ESPN still on last week: grade it, then move on
stale=true;const keep=mem.history;mem.history=JSON.stringify([{season:2026,week:15,style:'safest',result:null,price:100,p:.5,legs:[{game:'NO@TB',away:'NO',home:'TB',type:'ml',side:'NO',line:null,price:130,p:.4,label:'NO to win',result:null}]}]);
r=await refresh({store,now:t0+6e5,log});assert.equal(r.data.week,16);assert.equal(r.data.games.length,16);assert.equal(r.history[0].result,'won');stale=false;mem.history=keep;
// 2. paid mode
calls=[];r=await refresh({store,key:'SECRET',now:t0+12e5,log});assert.equal(r.data.games[0].total,37.5);assert.equal(r.data.games[0].openTotal,42.5);const hou=r.props.rows.filter(x=>x.game==='HOU@PHI');assert.deepEqual(hou.map(x=>x.player+x.stat).sort(),['C.J. StroudTd'.replace('T','t'),'Marvin Harrison Jr.recYds','Nico CollinsrecYds'].sort());const nc=hou.find(x=>x.player==='Nico Collins');assert(nc.over.line===56.5&&nc.under.line===58.5&&nc.num===12&&nc.center>56.5&&nc.center<58.5);const n1=calls.filter(c=>c.includes('/events/')).length;
calls=[];await refresh({store,key:'SECRET',now:t0+24e5,log});assert.equal(calls.filter(c=>c.includes('/events/')).length,0,'props wait 6h when far off');
// 3. bad price dropped, feed failure keeps old, secret never logged
bad=true;r=await refresh({store,now:t0+36e5,log});const g3=r.data.games[3];assert(!g3||g3.ml===null);bad=false;
broken={injuries:1};const before=mem.data;await assert.rejects(refresh({store,now:t0+48e5,log}));assert.equal(mem.data,before);broken={'odds-api':1};let L='';r=await refresh({store,key:'SECRET',now:t0+50e5,log:(...a)=>L+=a.join(' ')});assert.equal(r.data.games.length,16);assert(!L.includes('SECRET'));broken={};
// 4. lock within 24h, once; close-in props every 20 min; settle and freeze lines
const t1=Date.parse('2026-12-24T23:00Z');calls=[];r=await refresh({store,key:'SECRET',now:t1,log});assert.equal(r.history.filter(h=>h.style==='safest').length,5);assert.equal(r.history.filter(h=>h.style==='pick').length,3);const locked=r.history.length;calls=[];r=await refresh({store,key:'SECRET',now:t1+12e5,log});assert.equal(r.history.length,locked);assert(calls.some(c=>c.includes('events/o0/odds'))&&calls.filter(c=>c.includes('/events/o')).length===1,'only the close game');
G.forEach(g=>done[g.id]=[24,20]);r=await refresh({store,key:'SECRET',now:Date.parse('2026-12-29T06:00Z'),log});assert(r.history.every(h=>h.result&&h.legs.every(l=>l.result)),JSON.stringify(r.history.filter(h=>!h.result)));assert.equal(r.data.games[0].total,37.5);
console.log('all passed; first paid run made',n1,'prop calls; locked',locked,r.history.map(h=>h.style+' '+h.result).join(', '));

assert.deepEqual(r.results['2026|16'].scores['HOU@PHI'],[24,20]);assert.equal(r.results['2026|16'].stats['Marvin Harrison Jr.|recYds'],61);
// Usernames and saved slips, with a stand-in for the online store
const A=createRequire(import.meta.url)('./load-accounts.cjs');
const disk=()=>{const m={};return{getItem:k=>m[k]??null,setItem:(k,v)=>{m[k]=v},removeItem:k=>{delete m[k]}}};
const db={},tag=k=>k in db?'t'+db[k].length+db[k].slice(-20):'null_etag';let race=null;
const net=async(u,o={})=>{const k=u.split('/').pop();if(o.method==='PUT'){if(race){race();race=null}if(o.headers['if-match']!==tag(k))return{ok:false,status:412};db[k]=o.body;return{ok:true,status:200}}return{ok:true,status:200,headers:{get:()=>tag(k)},json:async()=>k in db?JSON.parse(db[k]):null}};
const leg={id:'x',game:'HOU@PHI',type:'ml',side:'HOU',line:null,price:-150,p:.6,label:'HOU to win',result:null},sl=(id,at)=>({id,at,season:2026,week:16,price:200,stake:10,p:.3,legs:[leg]});
const d1=A.make({storage:disk(),fetch:net,cloud:''});assert.equal(await d1.open('ab'),'invalid');assert.equal(await d1.open('<b>hi</b>'),'invalid');assert.equal(await d1.open('Deebo'),'device');assert(d1.add(sl('aaaaaa1','1')));d1.leave();assert.equal(await d1.open('deebo'),'taken');assert.equal(await d1.open('DEEBO',true),'device');assert.equal(d1.name,'Deebo');assert.equal(d1.slips.length,1);
const C='https://x.firebaseio.com/',s1=disk(),p1=A.make({storage:s1,fetch:net,cloud:C}),ph=A.make({storage:disk(),fetch:net,cloud:C}),other=A.make({storage:disk(),fetch:net,cloud:C});
assert.equal(await p1.open('Deebo'),'ok');p1.add(sl('aaaaaa1','1'));assert.equal(await p1.sync(),'ok');assert.equal(await other.open('deebo'),'taken');assert.equal(await other.open('nobody_x',true),'missing');
assert.equal(await ph.open('deebo',true),'ok');assert.equal(ph.slips.length,1);ph.add(sl('bbbbbb2','2'));p1.add(sl('cccccc3','3'));await ph.sync();await p1.sync();await ph.sync();assert.equal(p1.slips.length,3);assert.equal(ph.slips.length,3);
p1.remove('aaaaaa1');await p1.sync();await ph.sync();assert.equal(ph.slips.length,2,'delete reaches the other device');
p1.add(sl('dddddd4','4'));race=()=>{const v=JSON.parse(JSON.parse(db['deebo.json']));v.slips.push(sl('eeeeee5','5'));db['deebo.json']=JSON.stringify(JSON.stringify(v))};await p1.sync();assert.equal(p1.slips.length,4,'both sides kept when they save at once');
const early=A.make({storage:s1,fetch:net,cloud:C});assert.equal(early.name,'Deebo');const lone=disk(),q=A.make({storage:lone,fetch:net,cloud:''});await q.open('deebo');q.add(sl('ffffff6','6'));const q2=A.make({storage:lone,fetch:net,cloud:C});assert.equal(await q2.sync(),'taken');assert.equal(q2.slips.length,1);
assert.equal(A.clean({slips:[{id:'"><img',legs:[leg]},{...sl('gggggg7','7'),legs:[{...leg,game:'<x>@PHI'}]},{...sl('hhhhhh8','8'),price:'1'}],del:[{}]}).slips.length,0);
console.log('account tests passed');
// Tickets: up to 12 legs, same-game only when needed, never two sides of one bet
const M=(await import('../lib/model.cjs')).default,nw=Date.parse('2026-12-23T00:00Z');
const t12=M.picks(seed.data,{legs:12,now:nw}),p12=M.propPicks(seed.props,seed.data,{legs:12,now:nw}),p4=M.propPicks(seed.props,seed.data,{legs:4,now:nw});
assert.equal(t12.safest.legs.length,12);assert(!t12.safest.sameGame);assert.equal(p12.safest.legs.length,12);assert(p12.safest.sameGame);assert(!p4.safest.sameGame);
for(const x of [...Object.values(t12),...Object.values(p12)])if(x)assert.equal(new Set(x.legs.map(M.slot)).size,x.legs.length);
// Accuracy waits for every game in a parlay
const mk1=(res,k,all)=>({style:'safest',p:.5,result:res,legs:Array.from({length:k},(_,i)=>({result:i||all?'won':null}))});
const ac=M.accuracy([mk1('won',2,true),mk1('lost',3,true),mk1('lost',3,false)]);assert.deepEqual([ac.parlays.n,ac.parlays.hit],[2,1]);
console.log('ticket and accuracy tests passed');

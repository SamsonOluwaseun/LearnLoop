
'use strict';
/* ---------- settings you can change ---------- */
const CFG={roundSeconds:90,heatSeconds:60,price:100,
  jump:0.17,duck:0.38,side:0.6, // movement needed, as a share of torso length. Lower = easier
  levels:{little:{travel:4.6,gap:.72,window:1.3,name:'Little one'},big:{travel:3.8,gap:.62,window:.85,name:'Bigger one'},adult:{travel:3.0,gap:.56,window:.55,name:'Grown-up'}}};
// Body tracking (MediaPipe, Apache-2.0) is packed inside LearnLoop, so nothing is downloaded and no picture leaves the laptop.
const LIB=new URL('vendor/mediapipe',location.href).href;
const MODEL=new URL('vendor/mediapipe/pose_landmarker_lite.task',location.href).href;
const $=id=>document.getElementById(id),cv=$('c'),g=cv.getContext('2d'),video=$('v');
/* ---------- saved players ---------- */
const newP=(char,level,color)=>({id:'p'+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name:'',char,level,color,stars:0,owned:[],worn:{},steps:0,day:'',today:0,awards:[]});
let save={players:[newP('g1','little','#ff8a1f'),newP('b1','big','#12a5a0')],pick:null,music:true,xmas:new Date().getMonth()===11,tour:null};
try{const s=JSON.parse(localStorage.getItem('star-runners-2'));if(s&&Array.isArray(s.players)&&s.players.length)save={...save,...s}}catch(e){}
save.pick=(save.pick||save.players.slice(0,2).map(p=>p.id)).filter(i=>save.players.some(p=>p.id===i));
const store=()=>{try{localStorage.setItem('star-runners-2',JSON.stringify(save))}catch(e){}};
const who=id=>save.players.find(p=>p.id===id),nameOf=p=>p.name||'Player '+(save.players.indexOf(p)+1);
const plural=(k,w)=>`${k.toLocaleString('en-GB')} ${w}${k===1?'':'s'}`;
const look=(p,extra)=>{const worn={...p.worn,...extra};if(save.xmas&&!worn.head)worn.head='santa';return{char:p.char,color:p.color,worn}};
const addSteps=(p,k)=>{const d=new Date().toDateString();if(p.day!==d){p.day=d;p.today=0}p.today+=k;p.steps+=k};
let n=1,mode='menu',useCam=false,landmarker=null,stream=null;
let W=0,H=0,players=[],items=[],dist=0,nextAt=0,plan=[],timeLeft=0,total=90,countT=0,bits=[],lastNow=0,readyHold=0,lastVid=-1,poses=[],flash=null,doneAt=0,speedNow=1,boostUntil=-9,lastBoost=-9,banner=null,heat=null,route=[],leg=0,pending=null,seed=1;
const rand=()=>(seed=(seed*16807)%2147483647)/2147483647;
/* ---------- sound ---------- */
let ac=null;
function initAudio(){try{ac=ac||new (window.AudioContext||window.webkitAudioContext)();ac.resume()}catch(e){}}
function tone(f,d=.15,type='triangle',vol=.16,when=0,to){if(!ac)return;const t=ac.currentTime+when,o=ac.createOscillator(),a=ac.createGain();
 o.type=type;o.frequency.setValueAtTime(f,t);if(to)o.frequency.exponentialRampToValueAtTime(to,t+d);
 a.gain.setValueAtTime(vol,t);a.gain.exponentialRampToValueAtTime(.001,t+d);o.connect(a).connect(ac.destination);o.start(t);o.stop(t+d)}
function say(s){try{speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(s);u.lang='en-GB';u.rate=1.05;u.pitch=1.2;speechSynthesis.speak(u)}catch(e){}}

/* ---------- turns body landmarks into game moves ---------- */
const mid=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
function readBody(lm,aspect){
  const v=i=>lm[i].visibility??1,P=i=>({x:(1-lm[i].x)*aspect,y:lm[i].y});
  const sh=mid(P(11),P(12)),hip=mid(P(23),P(24)),torso=Math.hypot(sh.x-hip.x,sh.y-hip.y);
  return{sh,hip,torso,kd:P(25).y-P(26).y,ok:Math.min(v(11),v(12),v(23),v(24))>.5&&torso>.04,
    knees:Math.min(v(25),v(26))>.5&&Math.max(lm[25].y,lm[26].y)<1,
    handsUp:Math.max(lm[15].y,lm[16].y)<lm[0].y&&Math.min(v(15),v(16))>.4};
}
class Mover{
  constructor(){this.base=null;this.samples=[];this.reset()}
  reset(){this.lane=0;this.jumping=false;this.ducking=false;this.lastJump=-9;this.lastDuck=-9;this.jumps=0;this.ducks=0;this.steps=0;
    this.stepTimes=[];this.side=0;this.seen=-9;this.offSince=null}
  calibrate(b){if(b&&b.ok&&!b.handsUp){this.samples.push(b);if(this.samples.length>40)this.samples.shift()}}
  setBase(){const s=this.samples;if(!s.length)return false;const m=f=>s.map(f).sort((a,b)=>a-b)[s.length>>1];
    this.base={x:m(b=>b.hip.x),sy:m(b=>b.sh.y),hy:m(b=>b.hip.y),t:m(b=>b.torso)};this.samples=[];return true}
  update(b,t){
    if(!b||!b.ok)return;this.seen=t;
    if(!this.base){this.calibrate(b);if(this.samples.length>=12)this.setBase();return}
    const B=this.base,up=(B.sy-b.sh.y)/B.t,hu=(B.hy-b.hip.y)/B.t,dx=(b.hip.x-B.x)/B.t;
    const j=up>(this.jumping?CFG.jump*.5:CFG.jump)&&hu>(this.jumping?CFG.jump*.4:CFG.jump*.75);
    const d=-up>(this.ducking?CFG.duck*.6:CFG.duck);
    if(j&&!this.jumping)this.doJump(t);this.jumping=j;
    if(d){if(!this.ducking)this.ducks++;this.lastDuck=t}this.ducking=d;
    const s=CFG.side;
    this.lane=this.lane===0?(dx>s?1:dx<-s?-1:0):(this.lane===1?(dx<-s?-1:dx<s*.6?0:1):(dx>s?1:dx>-s*.6?0:-1));
    if(b.knees&&!j&&!d){const k=b.kd/B.t,sg=k>.13?1:k<-.13?-1:0;
      if(sg&&sg!==this.side){this.side=sg;this.steps++;this.stepTimes.push(t)}}
    this.stepTimes=this.stepTimes.filter(x=>t-x<2);
    /* follow slow drift, and recover if a child has moved nearer or further away */
    if(!j&&!d&&Math.abs(up)<.12){B.sy+=(b.sh.y-B.sy)*.01;B.hy+=(b.hip.y-B.hy)*.01}
    if(j||d){this.offSince??=t;if(t-this.offSince>(j?1.6:4)){B.sy=b.sh.y;B.hy=b.hip.y;B.t=Math.max(b.torso,B.t*.7);this.offSince=null}}else this.offSince=null;
  }
  doJump(t){this.lastJump=t;this.jumps++}
  get cadence(){return this.stepTimes.length/2}
}

/* ---------- camera ---------- */
async function startCamera(){
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('nocam');
  if(!stream||!stream.active){
    stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:960},height:{ideal:540},facingMode:'user'},audio:false});
    video.srcObject=stream;await video.play();
  }
  if(!landmarker){
    await fetch(MODEL,{method:'HEAD'}).then(r=>{if(!r.ok)throw 0}).catch(()=>{throw new Error('nomodel')});
    const m=await import(LIB+'/vision_bundle.mjs').catch(()=>{throw new Error('net')});
    const fs=await m.FilesetResolver.forVisionTasks(LIB+'/wasm').catch(()=>{throw new Error('net')});
    const opt=d=>({baseOptions:{modelAssetPath:MODEL,delegate:d},runningMode:'VIDEO',numPoses:4});
    try{landmarker=await m.PoseLandmarker.createFromOptions(fs,opt('GPU'))}
    catch(e){landmarker=await m.PoseLandmarker.createFromOptions(fs,opt('CPU')).catch(()=>{throw new Error('net')})}
  }
}
function stopCamera(){stream?.getTracks().forEach(t=>t.stop());stream=null;video.srcObject=null}
function detect(now){
  if(!useCam||!landmarker||video.readyState<2||video.currentTime===lastVid)return false;
  lastVid=video.currentTime;
  try{poses=landmarker.detectForVideo(video,now).landmarks||[]}catch(e){poses=[]}
  return true;
}
function assign(){ // which body belongs to which player; ignores people watching from behind
  const A=video.videoWidth/video.videoHeight||16/9,bs=poses.map(l=>readBody(l,A)).filter(b=>b.ok).sort((a,b)=>b.torso-a.torso);
  return players.map((p,i)=>{const B=mode==='play'&&p.m.base,mine=n===1?bs:bs.filter(b=>i?b.hip.x>=A/2:b.hip.x<A/2);
    return B&&mine.length>1?mine.filter(b=>b.torso>B.t*.55).sort((a,b)=>Math.abs(a.hip.x-B.x)-Math.abs(b.hip.x-B.x))[0]||mine[0]:mine[0]});
}

/* ---------- 3D building blocks ---------- */
const T3=THREE,U={bend:{value:0},hill:{value:0}};
function bendy(m){m.onBeforeCompile=s=>{s.uniforms.uBend=U.bend;s.uniforms.uHill=U.hill;
  s.vertexShader='uniform float uBend;uniform float uHill;\n'+s.vertexShader.replace('#include <project_vertex>',
  `vec4 wp=modelMatrix*vec4(transformed,1.0);float dz=max(0.0,-wp.z);wp.x+=uBend*dz*dz;wp.y+=uHill*dz*dz;vec4 mvPosition=viewMatrix*wp;gl_Position=projectionMatrix*mvPosition;`)};
  m.customProgramCacheKey=()=>'bendy';return m}
const SOLID=bendy(new T3.MeshLambertMaterial({vertexColors:true})),GLOW=bendy(new T3.MeshBasicMaterial({vertexColors:true}));
const tmpC=new T3.Color();
class B{ // collects simple shapes into one mesh
  constructor(){this.s=[];this.gl=[]}
  add(geo,c,x=0,y=0,z=0,o={}){let q=geo.index?geo.toNonIndexed():geo;q.deleteAttribute('uv');
    const m=new T3.Matrix4().compose(new T3.Vector3(x,y,z),new T3.Quaternion().setFromEuler(new T3.Euler(o.rx||0,o.ry||0,o.rz||0)),new T3.Vector3(o.sx||1,o.sy||1,o.sz||1));q.applyMatrix4(m);
    tmpC.set(c);const k=q.attributes.position.count,a=new Float32Array(k*3);for(let i=0;i<k;i++){a[i*3]=tmpC.r;a[i*3+1]=tmpC.g;a[i*3+2]=tmpC.b}
    q.setAttribute('color',new T3.BufferAttribute(a,3));(o.glow?this.gl:this.s).push(q);return this}
  box(w,h,d,c,x,y,z,o){return this.add(new T3.BoxGeometry(w,h,d),c,x,y,z,o)}
  cyl(r1,r2,h,c,x,y,z,o={}){return this.add(new T3.CylinderGeometry(r1,r2,h,o.n||12),c,x,y,z,o)}
  sph(r,c,x,y,z,o={}){return this.add(new T3.SphereGeometry(r,o.n||14,o.m||10),c,x,y,z,o)}
  cap(r,c,x,y,z,o={}){return this.add(new T3.SphereGeometry(r,16,8,0,6.2832,0,o.th||1.6),c,x,y,z,o)}
  pill(r,l,c,x,y,z,o){return this.add(new T3.CapsuleGeometry(r,l,5,12),c,x,y,z,o)}
  tor(r,t,c,x,y,z,o={}){return this.add(new T3.TorusGeometry(r,t,6,o.n||18,o.arc||6.2832),c,x,y,z,o)}
  shape(pts,d,c,x,y,z,o){const s=new T3.Shape();pts.forEach((p,i)=>i?s.lineTo(p[0],p[1]):s.moveTo(p[0],p[1]));const q=new T3.ExtrudeGeometry(s,{depth:d,bevelEnabled:true,bevelSize:d*.25,bevelThickness:d*.25,bevelSegments:1});q.translate(0,0,-d/2);return this.add(q,c,x,y,z,o)}
  geos(){const j=a=>a.length?T3.mergeGeometries(a):null;return[j(this.s),j(this.gl)]}
  mesh(){return fromGeos(this.geos())}
}
function fromGeos([a,b]){const g=new T3.Group();for(const[q,m]of[[a,SOLID],[b,GLOW]])if(q){const o=new T3.Mesh(q,m);o.frustumCulled=false;g.add(o)}return g}
const starPts=(r,k=.5)=>Array.from({length:10},(_,i)=>{const a=Math.PI/2+i*Math.PI/5,q=i%2?r*k:r;return[Math.cos(a)*q,Math.sin(a)*q]});
const boltPts=s=>[[.12,1],[-.5,-.12],[-.06,-.12],[-.16,-1],[.52,.2],[.08,.2],[.34,1]].map(p=>[p[0]*s,p[1]*s]);

/* ---------- children ---------- */
const CHARS=[
 {id:'g1',label:'Girl with puffs',skin:'#7a4a2b',hair:'#1d1514',style:'puffs',skirt:true},
 {id:'g2',label:'Girl with braids',skin:'#a86b40',hair:'#2a1a14',style:'braids',skirt:false},
 {id:'g3',label:'Girl with a ponytail',skin:'#f0c19c',hair:'#b5532a',style:'pony',skirt:true},
 {id:'b1',label:'Boy with a flat top',skin:'#6b3f25',hair:'#17110f',style:'flat'},
 {id:'b2',label:'Boy with curls',skin:'#b77a4c',hair:'#38221a',style:'curls'},
 {id:'b3',label:'Boy with spiky hair',skin:'#f3c9a5',hair:'#d9a13c',style:'spiky'},
 {id:'a1',label:'Grown-up woman',skin:'#7f4e2e',hair:'#1d1514',style:'bun',adult:true},
 {id:'a2',label:'Grown-up man',skin:'#70442a',hair:'#17110f',style:'short',adult:true},
 {id:'a3',label:'Grown-up woman with long hair',skin:'#efc3a0',hair:'#6b3b22',style:'pony',adult:true},
 {id:'a4',label:'Grown-up man with grey hair',skin:'#eebf9d',hair:'#b9bcc4',style:'short',adult:true}];
const COLOURS=[['Red','#e8413c'],['Orange','#ff8a1f'],['Yellow','#ffc91f'],['Green','#35ad54'],['Teal','#12a5a0'],['Blue','#2f74e0'],['Purple','#8a4fd8'],['Pink','#f2609f']];
const SHOP=[
 {id:'crown',slot:'head',name:'Crown'},{id:'guard',slot:'head',name:'Royal guard hat'},{id:'bobble',slot:'head',name:'Bobble hat'},{id:'bow',slot:'head',name:'Big bow'},
 {id:'phones',slot:'head',name:'Headphones'},{id:'shades',slot:'face',name:'Sunglasses'},{id:'stars',slot:'face',name:'Star glasses'},{id:'cape',slot:'back',name:'Hero cape'},
 {id:'wings',slot:'back',name:'Butterfly wings'},{id:'jet',slot:'back',name:'Rocket pack'},{id:'boots',slot:'feet',name:'Light-up trainers'},{id:'rainbow',slot:'trail',name:'Rainbow trail'}];
function makeChar(look){
  const C=CHARS.find(c=>c.id===look.char)||CHARS[0],col=look.color,W=look.worn||{},root=new T3.Group(),body=new T3.Group();root.add(body);
  const part=(b,x,y,z,par=body)=>{const m=b.mesh();m.position.set(x,y,z);par.add(m);return m};
  // the front of a child faces away from the camera, towards minus z
  const t=new B().pill(.31,.34,col,0,1.02,0,{sz:.85}).tor(.27,.05,'#ffffff',0,1.0,0,{rx:Math.PI/2,sy:.85});
  t.shape(starPts(.17),.04,'#ffffff',0,1.16,.27,{rx:-.08}).shape(starPts(.13),.04,'#ffffff',0,1.12,-.27);
  if(C.skirt)t.cyl(.27,.5,.32,'#33426f',0,.68,0,{sz:.9});else t.cyl(.29,.3,.24,'#33426f',0,.68,0,{sz:.85});
  if(W.back==='cape')t.add(new T3.CylinderGeometry(.32,.62,1.1,14,1,true,-1.1,2.2),'#d92b45',0,.86,.06,{sz:.9}).add(new T3.CylinderGeometry(.31,.61,1.1,14,1,true,-1.1,2.2).scale(1,1,1),'#ffd23f',0,.80,.075,{sz:.9,sy:.96}).add(new T3.CylinderGeometry(.33,.61,1.02,14,1,true,-1.08,2.16),'#d92b45',0,.9,.1,{sz:.9});
  if(W.back==='jet'){for(const s of[-1,1])t.cyl(.13,.13,.55,'#dfe5ee',s*.16,1.05,.4).add(new T3.ConeGeometry(.13,.22,12),'#e8413c',s*.16,1.43,.4).add(new T3.ConeGeometry(.11,.4,10),'#ffb21f',s*.16,.6,.4,{rx:Math.PI,glow:1})}
  part(t,0,0,0);
  const wings=[];if(W.back==='wings')for(const s of[-1,1]){const w=new B();w.sph(.42,'#ff7fc0',s*.46,.24,0,{sz:.12,sx:.95}).sph(.3,'#8f6bff',s*.36,-.28,0,{sz:.12}).sph(.16,'#ffe05c',s*.5,.28,.05,{sz:.12}).sph(.11,'#ffe05c',s*.38,-.28,.04,{sz:.12});wings.push([part(w,0,1.12,.32),s])}
  const limb=(x,y,leg)=>{const b=new B();if(leg){b.pill(.105,.3,C.skirt?C.skin:'#33426f',0,-.24,0);const bt=W.feet==='boots';b.box(.23,.17,.38,bt?'#ffffff':col,0,-.52,-.06).box(.25,.07,.4,bt?'#33f0ff':'#ffffff',0,-.6,-.06,{glow:bt});if(bt)b.box(.24,.05,.05,'#ff4fd0',0,-.48,.14,{glow:1})}
    else b.pill(.09,.16,col,0,-.1,0).pill(.075,.24,C.skin,0,-.3,0).sph(.1,C.skin,0,-.48,0);return part(b,x,y,0)};
  const legs=[limb(-.16,.64,1),limb(.16,.64,1)],arms=[limb(-.38,1.24),limb(.38,1.24)];
  const head=new T3.Group();head.position.set(0,1.78,0);body.add(head);
  const h=new B().sph(.43,C.skin,0,0,0,{sy:.96}).sph(.09,C.skin,-.42,-.02,0).sph(.09,C.skin,.42,-.02,0);
  for(const s of[-1,1])h.sph(.075,'#1c1a22',s*.15,.03,-.385,{sy:1.25,sz:.5}).sph(.025,'#ffffff',s*.15+.02,.07,-.425).sph(.06,'#ef8f80',s*.25,-.1,-.335,{sz:.35,sy:.7});
  h.tor(.1,.02,'#8b2f2f',0,-.12,-.4,{rz:Math.PI,arc:Math.PI});
  const H=C.hair,cap=(k=1)=>h.cap(.455*k,H,0,.03,.03,{rx:.42,th:1.5});
  if(C.style==='puffs'){cap();for(const s of[-1,1])h.sph(.25,H,s*.36,.36,.06).tor(.12,.035,col,s*.26,.27,.05,{ry:Math.PI/2,rz:s*.7})}
  if(C.style==='braids'){cap();for(let i=-3;i<=3;i++){const x=i*.115;for(let k=0;k<5;k++)h.sph(.07,H,x,.02-k*.105,.41-Math.abs(i)*.045,{n:8,m:6});h.sph(.055,i%2?'#ffd23f':col,x,-.52,.41-Math.abs(i)*.045,{n:8,m:6})}}
  if(C.style==='pony'){cap();h.tor(.1,.045,col,0,.2,.46,{}).sph(.17,H,0,.14,.58).sph(.15,H,0,-.06,.63).sph(.12,H,0,-.25,.62).sph(.08,H,0,-.4,.58)}
  if(C.style==='flat'){h.cap(.44,H,0,.02,.02,{rx:.35,th:1.45}).cyl(.4,.36,.3,H,0,.4,0,{n:18})}
  if(C.style==='curls'){h.cap(.44,H,0,.03,.03,{rx:.4,th:1.5});for(let i=0;i<26;i++){const a=i*2.4,r=Math.sqrt(i/26)*.4,y=.42-r*r*.9;h.sph(.12,H,Math.cos(a)*r,y,Math.sin(a)*r+.07,{n:8,m:6})}}
  if(C.style==='spiky'){cap();for(let i=0;i<13;i++){const a=i*2.4,r=Math.sqrt(i/13)*.34;h.add(new T3.ConeGeometry(.13,.3,7),H,Math.cos(a)*r,.45-r*.45,Math.sin(a)*r+.03,{rx:Math.sin(a)*r*1.8+.1,rz:-Math.cos(a)*r*1.8})}}
  if(C.style==='bun'){cap();h.sph(.21,H,0,.45,.16).tor(.13,.04,col,0,.34,.13,{rx:Math.PI/2-.3})}
  if(C.style==='short'){h.cap(.45,H,0,.03,.03,{rx:.4,th:1.4});h.sph(.3,H,0,-.2,-.16,{sy:.6,sz:.9}).sph(.12,C.skin,0,-.12,-.37,{sz:.5,sx:1.2,sy:.6})}
  const top=C.style==='flat'?.53:.38;
  if(W.head==='crown'){h.cyl(.27,.25,.16,'#ffc91f',0,top+.06,0,{n:18});for(let i=0;i<6;i++){const a=i/6*6.283;h.add(new T3.ConeGeometry(.075,.2,6),'#ffc91f',Math.cos(a)*.22,top+.22,Math.sin(a)*.22).sph(.045,i%2?'#e8413c':'#2fc2ff',Math.cos(a)*.27,top+.07,Math.sin(a)*.27,{n:8,m:6})}}
  if(W.head==='guard')h.pill(.36,.38,'#17161c',0,top+.24,.02).tor(.385,.025,'#ffc91f',0,-.08,-.04,{rx:.1,arc:6.283,sy:1.1}).sph(.09,col,.34,top+.3,0);
  if(W.head==='santa')h.add(new T3.ConeGeometry(.42,.75,16),'#e02b35',.05,top+.24,.06,{rz:-.22}).tor(.41,.09,'#ffffff',0,top-.1,.03,{rx:Math.PI/2}).sph(.12,'#ffffff',.17,top+.62,.06);
  if(W.head==='bobble')h.cap(.47,col,0,.1,.02,{th:1.5}).tor(.45,.08,'#ffffff',0,.14,.02,{rx:Math.PI/2}).sph(.17,'#ffffff',0,top+.28,0);
  if(W.head==='bow'){for(const s of[-1,1])h.add(new T3.ConeGeometry(.24,.42,10),'#ff4f9a',s*.24,top+.13,.05,{rz:s*Math.PI/2,sz:.55});h.sph(.11,'#ffd23f',0,top+.13,.05)}
  if(W.head==='phones'){h.tor(.5,.05,'#2b2f45',0,.02,0,{arc:Math.PI});for(const s of[-1,1])h.cyl(.17,.17,.14,col,s*.49,0,0,{rz:Math.PI/2}).cyl(.09,.09,.16,'#ffffff',s*.5,0,0,{rz:Math.PI/2})}
  if(W.face==='shades'){for(const s of[-1,1])h.cyl(.14,.14,.05,'#15151d',s*.16,.03,-.42,{rx:Math.PI/2}).box(.04,.04,.42,'#e8413c',s*.42,.06,-.2);h.box(.12,.04,.05,'#e8413c',0,.05,-.44)}
  if(W.face==='stars'){for(const s of[-1,1])h.shape(starPts(.19),.04,'#ff4f9a',s*.18,.03,-.43).shape(starPts(.11),.04,'#fff27a',s*.18,.03,-.46).box(.04,.04,.42,'#ff4f9a',s*.42,.06,-.2);h.box(.1,.04,.05,'#ff4f9a',0,.03,-.44)}
  const hm=h.mesh();head.add(hm);
  if(C.adult){root.scale.setScalar(1.18);head.scale.setScalar(.84);head.position.y=1.72}
  let trail=null;if(W.trail==='rainbow'){const r=new B();['#e8413c','#ff8a1f','#ffd21f','#35ad54','#2f74e0','#8a4fd8'].forEach((c,i)=>r.box(.13,.05,2.6,c,(i-2.5)*.13,0,1.55,{glow:1}));trail=part(r,0,.5,0,root)}
  return{root,body,legs,arms,head,wings,trail};
}
function pose(c,o){ // o: run phase, hop 0..1, duck, tilt, cheer, t
  const s=Math.sin(o.run||0),a=o.idle?0:.95;c.legs[0].rotation.x=s*a;c.legs[1].rotation.x=-s*a;c.arms[0].rotation.x=-s*a;c.arms[1].rotation.x=s*a;
  c.arms[0].rotation.z=-.18;c.arms[1].rotation.z=.18;
  if(o.hop>0||o.cheer){const u=o.cheer?2.7+Math.sin(o.t*9)*.2:2.6*o.hop;c.arms[0].rotation.set(0,0,-u);c.arms[1].rotation.set(0,0,u)}
  if(o.wave){c.arms[1].rotation.set(0,0,2.5+Math.sin(o.t*7)*.3)}
  c.body.position.y=(o.idle?Math.abs(Math.sin((o.t||0)*3))*.03:Math.abs(s)*.09);
  c.root.position.y=(o.hop||0)*1.75+(o.cheer?Math.abs(Math.sin(o.t*5))*.25:0);
  const k=o.duck?.55:1;c.body.scale.y+=(k-c.body.scale.y)*.4;c.body.scale.x=c.body.scale.z=1+(1-c.body.scale.y)*.25;
  c.root.rotation.z=o.tilt||0;c.head.rotation.z=Math.sin((o.t||0)*2)*.05;
  for(const[w,sd]of c.wings)w.rotation.y=sd*(.25+Math.sin((o.t||0)*11)*.45);
  if(c.trail){c.trail.visible=!o.idle;c.trail.rotation.x=.12+Math.sin((o.t||0)*6)*.05}
}

/* ---------- London ---------- */
const PLACES=[
 {id:'west',name:'Westminster',top:'#3f9fe0',low:'#d7f0fb',ground:'#7fbf6a',pave:'#cfc6b2',road:'#70757f',sun:2.2,sky:'#a9c8dc'},
 {id:'bridge',name:'Tower Bridge',top:'#5b83d8',low:'#ffd9a8',ground:'#3f93c9',pave:'#c9d3de',road:'#6d7480',sun:2.1,sky:'#b99fb0',water:1},
 {id:'camden',name:'Camden Market',top:'#6a5fd0',low:'#ffb98f',ground:'#c08e6d',pave:'#b99a86',road:'#66606e',sun:2.1,sky:'#b17f9b'},
 {id:'notting',name:'Notting Hill',top:'#4fb4ee',low:'#ffeef4',ground:'#94c97f',pave:'#ddd2c8',road:'#7b7f88',sun:2.3,sky:'#c3c9da'},
 {id:'park',name:'Hyde Park',top:'#46b0e6',low:'#e9f8d8',ground:'#6cbf55',pave:'#9bd37e',road:'#d3b37e',sun:2.3,sky:'#8fc6a4'},
 {id:'green',name:'Greenwich',top:'#141a4d',low:'#5a4a9c',ground:'#2f6b54',pave:'#66709a',road:'#4a5078',sun:1.25,sky:'#3a3b78',night:1}];
const rnd=(s=>()=>{s=(s*16807)%2147483647;return s/2147483647})(4217),pick=a=>a[rnd()*a.length|0];
function windows(b,w,h,z,cols,rows,y0,c,frame,glow){for(let i=0;i<cols;i++)for(let j=0;j<rows;j++){const x=(i-(cols-1)/2)*w/cols,y=y0+j*(h-y0)/rows;b.box(w/cols*.56,(h-y0)/rows*.62,.12,frame,x,y,z);b.box(w/cols*.42,(h-y0)/rows*.5,.16,glow&&rnd()<.6?'#ffe08a':c,x,y,z,{glow:glow})}}
const LAMP=n=>{const b=new B().cyl(.08,.13,4,'#25303a',0,2,0,{n:8}).box(.5,.08,.08,'#25303a',0,3.6,0).cyl(.2,.13,.5,n?'#fff0a8':'#fff7d6',0,4.2,0,{n:6,glow:1}).add(new T3.ConeGeometry(.28,.26,6),'#25303a',0,4.58,0);return b.geos()};
const PHONE=()=>{const b=new B().box(1.15,2.7,1.15,'#d3202a',0,1.35,0).cap(.78,'#d3202a',0,2.45,0,{sy:.6}).box(1.0,.2,1.18,'#fff6e0',0,2.5,0);for(const r of[0,1,2,3])for(let i=0;i<3;i++)for(let j=0;j<4;j++){const q=(i-1)*.3,y=.55+j*.45;r<2?b.box(.23,.36,1.18*1,'#cfeaf5',q,y,0):b.box(1.18,.36,.23,'#cfeaf5',0,y,q)}return b.geos()};
const POST=()=>new B().cyl(.42,.42,1.45,'#d3202a',0,.85,0,{n:16}).cyl(.46,.46,.16,'#1c1c22',0,.08,0,{n:16}).cyl(.48,.48,.12,'#d3202a',0,1.6,0,{n:16}).cap(.46,'#d3202a',0,1.62,0,{sy:.5}).box(.45,.08,.1,'#1c1c22',0,1.3,.42).box(.3,.3,.06,'#ffffff',0,.95,.42).geos();
const BUS=()=>{const b=new B().box(8,3.9,2.5,'#d8232c',0,2.35,0).box(7.6,.12,2.52,'#fff3dc',0,2.35,0).box(8.05,.25,2.3,'#a81820',0,.5,0);for(let i=0;i<7;i++)for(const y of[1.65,3.25])b.box(.86,.85,2.56,'#bfe4f2',-3.3+i*1.08,y,0);b.box(8.06,.8,1.9,'#bfe4f2',0,3.25,0).box(8.06,.9,1.9,'#bfe4f2',0,1.65,0);for(const x of[-2.6,2.6])b.cyl(.52,.52,2.6,'#1d1d24',x,.52,0,{rx:Math.PI/2}).cyl(.24,.24,2.66,'#d6d9df',x,.52,0,{rx:Math.PI/2});for(const s of[-.8,.8])b.sph(.17,'#fff3a0',4.02,.85,s,{glow:1});return b.geos()};
const TAXI=()=>{const b=new B().box(4.3,.85,1.8,'#17181f',0,.85,0).pill(.8,1.2,'#17181f',-.15,1.35,0,{rz:Math.PI/2,sz:1.05}).box(1.9,.55,1.72,'#bfe4f2',-.15,1.62,0).box(.7,.26,.5,'#ffb52e',-.1,2.25,0,{glow:1});for(const x of[-1.35,1.35])b.cyl(.42,.42,1.9,'#0c0c10',x,.42,0,{rx:Math.PI/2}).cyl(.2,.2,1.95,'#cfd3da',x,.42,0,{rx:Math.PI/2});return b.geos()};
const TREE=(cs,s=1)=>{const b=new B().cyl(.2*s,.3*s,2.2*s,'#7d5434',0,1.1*s,0,{n:8});for(let i=0;i<6;i++)b.sph((.85+rnd()*.35)*s,pick(cs),(rnd()-.5)*1.7*s,(2.7+rnd()*1.4)*s,(rnd()-.5)*1.7*s,{n:9,m:7});return b.geos()};
const STONE=()=>{const c=pick(['#e3cf9f','#d8c08c','#ead9b1']),h=8+rnd()*3,b=new B().box(8.6,h,5,c,0,h/2,0);windows(b,8,h,2.5,5,3,1.5,'#5d7f97','#f5e8c6');for(let i=0;i<=5;i++)b.box(.35,h+1,.4,'#cdb27c',(i-2.5)*1.66,h/2,2.6).add(new T3.ConeGeometry(.3,1.5,4),'#b99a63',(i-2.5)*1.66,h+1.2,2.6);b.box(8.6,.4,5.2,'#cdb27c',0,h,0).add(new T3.CylinderGeometry(.1,3,2,4),'#6f7f88',0,h+1.1,0,{ry:Math.PI/4,sx:1.9});return b.geos()};
const TERRACE=()=>{const cs=['#ff9fb6','#8fd3f0','#ffe08a','#a8e0b2','#d4b4f2','#ffb98a','#fff2e2','#7fd0c8'],b=new B();for(const x of[-2.15,2.15]){const h=7+rnd()*.8,c=pick(cs);b.box(4.25,h,5,c,x,h/2,0).box(4.35,.3,5.2,'#ffffff',x,h,0);for(let j=0;j<3;j++)for(const q of[-1,1]){const y=1.75+j*2.05;if(j===0&&q>0){b.box(1.05,2.2,.16,'#ffffff',x+q,1.3,2.5).box(.8,1.95,.22,pick(['#d3202a','#24508f','#2f7a4b','#222']),x+q,1.2,2.5).sph(.06,'#ffd23f',x+q+.25,1.2,2.65,{n:6,m:5});continue}b.box(1.2,1.5,.16,'#ffffff',x+q,y,2.5).box(.92,1.22,.2,'#6fa3bd',x+q,y,2.5).box(.06,1.22,.24,'#ffffff',x+q,y,2.5).box(1.25,.16,.4,'#8a5a3a',x+q,y-.8,2.65);for(let k=-1;k<2;k++)b.sph(.16,pick(['#ff5b8a','#ffcf3a','#ff7a3a','#b45bff']),x+q+k*.35,y-.62,2.75,{n:7,m:5})}b.box(.7,1.2,.7,'#b5694e',x+1.3,h+.6,-.6)}return b.geos()};
const SHOPF=()=>{const cs=['#f04f78','#23a7a0','#ffb52e','#7450d8','#3f8ae0','#f0703a','#59b84a'],b=new B(),h=7+rnd()*2.5,c=pick(cs),a=pick(cs);b.box(8.4,h,5,c,0,h/2,0);windows(b,8,h,2.5,4,2,4.6,'#ffe9a8','#ffffff',1);b.box(7.6,2.4,.14,'#ffe9b0',0,1.5,2.5,{glow:1});for(let i=0;i<4;i++)b.box(.14,2.4,.2,'#3a2b3f',-2.9+i*1.93,1.5,2.55);for(let i=0;i<10;i++)b.box(.84,.12,1.7,i%2?'#ffffff':a,-3.78+i*.84,3.05,3.2,{rx:.35});const k=rnd()*4|0;
  if(k===0)b.box(1.5,2,1.1,'#7b2f2f',0,h-1.2,3.1).box(2.6,1,1.2,'#7b2f2f',.5,h-2.3,3.1).box(2.8,.3,1.3,'#f7e9c9',.5,h-2.9,3.1).tor(.35,.08,'#f7e9c9',-.2,h-1.1,3.7);
  if(k===1)b.shape(starPts(1.5),.4,'#ffd23f',0,h-1.4,3);if(k===2)b.tor(1.05,.42,'#ff8fc0',0,h-1.4,3.0).tor(1.05,.2,'#fff1c9',0,h-1.4,3.35);
  if(k===3){b.sph(1,'#ff5fa0',0,h-.9,3.1).sph(.85,'#fff2c9',0,h-1.6,3.1).add(new T3.ConeGeometry(.75,1.7,12),'#d99a55',0,h-2.8,3.1,{rx:Math.PI})}
  return b.geos()};
const STALL=()=>{const b=new B(),a=pick(['#e8413c','#2f74e0','#35ad54','#f2609f']);b.box(3.2,1,1.4,'#a8693d',0,.5,0);for(const x of[-1.5,1.5])b.cyl(.06,.06,2.8,'#f5efe2',x,1.4,.6,{n:6});for(let i=0;i<8;i++)b.box(.45,.1,2.1,i%2?'#ffffff':a,-1.58+i*.45,2.85,.1,{rx:.16});for(let i=0;i<16;i++)b.sph(.2,pick(['#ff5a3c','#ffb52e','#7ac943','#a24fd0','#ffe14a']),-1.35+(i%8)*.38,1.15,(i>7?.3:-.2),{n:7,m:5});return b.geos()};
const RAIL=()=>{const b=new B();b.box(9,.18,.2,'#ffffff',0,1.25,0).box(9,.14,.16,'#2f7fc4',0,.25,0);for(let i=0;i<6;i++)b.box(.2,1.3,.2,'#2f7fc4',-4.5+i*1.8,.65,0);for(let i=0;i<5;i++)b.box(1.9,.1,.1,'#ffffff',-3.6+i*1.8,.75,0,{rz:.55}).box(1.9,.1,.1,'#ffffff',-3.6+i*1.8,.75,0,{rz:-.55});return b.geos()};
const BOAT=()=>{const c=pick(['#e8413c','#ffffff','#ffb52e']);return new B().box(5,.9,2,c,0,.3,0).add(new T3.ConeGeometry(1,1.8,4),c,3.2,.3,0,{rz:-Math.PI/2,rx:Math.PI/4,sy:1}).box(2.6,1,1.4,'#f7fbff',-.4,1.2,0).box(2.65,.4,1.44,'#4f86a8',-.4,1.3,0).cyl(.25,.25,.9,'#24508f',-1,2.1,0).geos()};
const POND=()=>{const b=new B().cyl(5.4,5.4,.1,'#5fb9e6',0,.06,0,{n:26,sz:.6}).tor(5.4,.2,'#e6d6a8',0,.06,0,{rx:Math.PI/2,sy:.6,n:26});for(const[x,z]of[[-2,.6],[1.2,-.8],[2.6,1]])b.sph(.42,'#ffffff',x,.42,z,{sx:1.35}).cyl(.09,.12,.8,'#ffffff',x+.45,.85,z,{n:7,rz:-.2}).sph(.17,'#ffffff',x+.56,1.3,z,{n:8,m:6}).add(new T3.ConeGeometry(.07,.24,6),'#ff8a1f',x+.78,1.28,z,{rz:-Math.PI/2});return b.geos()};
const DECK=()=>{const b=new B();[['#e8413c',-1.3],['#2f74e0',0],['#ffc91f',1.3]].forEach(([c,x])=>{for(let i=0;i<4;i++)b.box(.24,.08,1.5,i%2?'#ffffff':c,x-.36+i*.24,.75,0,{rx:.75});for(const s of[-.5,.5])b.box(.07,1.5,.07,'#a8693d',x+s,.6,0,{rx:-.7})});return b.geos()};
const HOUSEN=()=>{const h=6+rnd()*2.5,b=new B().box(8.4,h,5,pick(['#5d5a94','#6a5c86','#4f6394']),0,h/2,0);windows(b,8,h,2.5,4,3,1.6,'#3b4378','#c9c8ea',1);b.add(new T3.CylinderGeometry(.1,3.2,2.2,4),'#383a68',0,h+1.1,0,{ry:Math.PI/4,sx:1.9});return b.geos()};
const DOME=()=>{const b=new B().cyl(2.6,2.8,5,'#a8584a',0,2.5,0,{n:16}).cyl(2.8,2.8,.4,'#fff1d8',0,5,0,{n:16}).cap(2.6,'#e9edf7',0,5.1,0).box(.8,2.4,.8,'#22264e',.4,6.6,1.6,{rx:-.7}).cyl(.35,.45,3,'#ffd23f',.4,7.6,2.4,{rx:.85});for(let i=0;i<8;i++){const a=i/8*6.283;b.box(.6,1.4,.2,'#ffe08a',Math.sin(a)*2.72,2.8,Math.cos(a)*2.72,{ry:a,glow:1})}return b.geos()};
const SHIP=()=>{const b=new B().box(12,2,3,'#22264e',0,1.4,0).box(12.1,.3,3.1,'#ffd23f',0,2.3,0).add(new T3.ConeGeometry(1.5,3.4,4),'#22264e',7.4,1.6,0,{rz:-Math.PI/2,rx:Math.PI/4});for(const x of[-3.8,0,3.8]){b.cyl(.14,.2,11,'#a8764a',x,7,0,{n:8});for(let j=0;j<3;j++)b.box(3-j*.5,2.1,.12,'#fff3da',x,5+j*2.6,.3,{rx:-.12}).box(3.4-j*.5,.12,.12,'#a8764a',x,6.1+j*2.6,.2)}return b.geos()};
const CLOCK=()=>{const c='#dfc488',b=new B().box(5,20,5,c,0,10,0);for(const s of[-1,1])for(const q of[-1,1])b.box(.6,21,.6,'#c4a565',s*2.4,10.5,q*2.4).add(new T3.ConeGeometry(.45,2,4),'#c4a565',s*2.4,26.6,q*2.4);for(let j=0;j<5;j++)for(let i=-1;i<2;i++)b.box(.5,2.4,5.1,'#8a744a',i*1.3,3+j*3.3,0).box(5.1,2.4,.5,'#8a744a',0,3+j*3.3,i*1.3);b.box(5.7,5.4,5.7,c,0,22.6,0);for(const r of[0,1,2,3]){const a=r*Math.PI/2,x=Math.sin(a)*2.9,z=Math.cos(a)*2.9;b.cyl(2.2,2.2,.12,'#ffd23f',x,22.6,z,{n:24,rx:Math.PI/2,ry:0,...(r%2?{rx:0,rz:Math.PI/2}:{})}).cyl(1.95,1.95,.2,'#fffdf0',x,22.6,z,{n:24,glow:1,...(r%2?{rz:Math.PI/2}:{rx:Math.PI/2})});const f=(w,h,ox,oy)=>r%2?b.box(.3,h,w,'#1c1c22',x,22.6+oy,ox,{}):b.box(w,h,.3,'#1c1c22',ox,22.6+oy,z,{});f(.18,1.6,0,.7);f(1.2,.18,.5,0)}b.add(new T3.ConeGeometry(4,6,4),'#4d6470',0,28.3,0,{ry:Math.PI/4}).cyl(.1,.2,2.4,'#ffd23f',0,32,0);return b.geos()};
const TOWERS=()=>{const b=new B();for(const s of[-1,1]){b.box(4.4,17,5,'#d9c9a6',s*8.2,8.5,0);for(const p of[-1,1])for(const q of[-1,1])b.cyl(.6,.6,18.5,'#c4b18a',s*8.2+p*2.1,9.2,q*2.4,{n:8}).add(new T3.ConeGeometry(.75,2.6,8),'#4f7fa8',s*8.2+p*2.1,19.7,q*2.4);for(let j=0;j<4;j++)for(const q of[-.8,.8])b.box(.8,1.9,5.1,'#4d6f8c',s*8.2+q,3.5+j*3.6,0);b.add(new T3.ConeGeometry(2.7,5,4),'#4f7fa8',s*8.2,19.6,0,{ry:Math.PI/4}).cyl(.08,.08,1.8,'#ffd23f',s*8.2,22.6,0)}for(const y of[11.2,13.4])b.box(12.4,.45,2.4,'#2f8fd6',0,y,0);for(let i=0;i<7;i++)b.box(.2,2.2,2.4,'#ffffff',-5.4+i*1.8,12.3,0);for(let i=0;i<9;i++)b.sph(.16,'#fff0a8',-4.8+i*1.2,10.9,1.2,{glow:1,n:7,m:5});return b.geos()};
const WHEEL=()=>{const b=new B().tor(10,.28,'#f4f8ff',0,0,0,{n:40}).tor(9.1,.14,'#f4f8ff',0,0,0,{n:40}).cyl(.7,.7,1.4,'#f4f8ff',0,0,0,{rx:Math.PI/2});for(let i=0;i<16;i++){const a=i/16*6.283;b.cyl(.05,.05,9.6,'#dfe8f2',Math.cos(a)*4.8,Math.sin(a)*4.8,0,{rz:a-Math.PI/2,n:5}).sph(.75,pick(['#ff6f91','#6fd0ff','#ffe07a']),Math.cos(a)*10.7,Math.sin(a)*10.7,0,{n:9,m:7})}return b.geos()};
const WHEELB=()=>new B().cyl(.25,.4,13,'#e6edf5',-2.4,6,1,{rz:-.36,n:8}).cyl(.25,.4,13,'#e6edf5',2.4,6,1,{rz:.36,n:8}).geos();
const BUNT=()=>{const b=new B().cyl(.03,.03,16,'#ffffff',0,7.2,0,{rz:Math.PI/2,n:5});['#e8413c','#ffc91f','#35ad54','#2f74e0','#f2609f'].forEach((_,k,a)=>{for(let i=0;i<4;i++)b.add(new T3.ConeGeometry(.35,.8,3),a[k],-7.4+(k+i*5)*.78,6.8,0,{rx:Math.PI,sz:.2})});return b.geos()};
const SQU=()=>new B().sph(.35,'#b5642f',0,.4,0,{sy:1.2}).sph(.24,'#b5642f',0,.95,-.1).sph(.28,'#d9803f',0,.6,.4,{sy:1.6}).sph(.2,'#d9803f',0,1.1,.5).geos();
const XTREE=()=>{const b=new B().cyl(.2,.25,.8,'#7d5434',0,.4,0,{n:8});for(let i=0;i<3;i++)b.add(new T3.ConeGeometry(1.35-i*.33,1.5,12),'#2b8a4a',0,1.4+i*.95,0);for(let i=0;i<20;i++){const y=.95+i*.145,r=(1.28-(y-.9)*.38);b.sph(.09,['#ffe05c','#ff5b6e','#5cd0ff'][i%3],Math.cos(i*2.4)*r,y,Math.sin(i*2.4)*r,{glow:1,n:7,m:5})}b.shape(starPts(.36),.1,'#ffd23f',0,4.3,0,{glow:1});return b.geos()};
const PF={};
function buildWorld(){
  const many=(f,k,...a)=>Array.from({length:k},()=>f(...a));
  PF.lamp=LAMP();PF.lampN=LAMP(1);PF.phone=PHONE();PF.post=POST();PF.bus=BUS();PF.taxi=TAXI();
  PF.tree=many(TREE,4,['#4fae4a','#62bf52','#3d9a48','#7acb5c']);PF.big=many(TREE,3,['#4fae4a','#62bf52','#3d9a48'],1.7);PF.pink=many(TREE,3,['#ffb3cf','#ff9cc2','#ffd1e1']);PF.dark=many(TREE,3,['#2c6a58','#357a62','#275a55']);
  PF.stone=many(STONE,4);PF.terr=many(TERRACE,5);PF.shop=many(SHOPF,8);PF.stall=many(STALL,3);PF.rail=RAIL();PF.boat=many(BOAT,3);PF.pond=POND();PF.deck=DECK();PF.housen=many(HOUSEN,4);PF.dome=DOME();PF.ship=SHIP();PF.clock=CLOCK();PF.towers=TOWERS();PF.wheel=WHEEL();PF.wheelb=WHEELB();PF.bunt=BUNT();PF.squ=SQU();PF.xtree=XTREE();
  // things on the road
  const low=new B();for(const x of[-2.55,0,2.55]){for(let i=0;i<6;i++)low.box(.41,.34,.16,i%2?'#ffffff':'#e8413c',x-1.02+i*.41,.68,0);for(const s of[-.95,.95])low.box(.14,.85,.5,'#ffb52e',x+s,.42,0);low.sph(.13,'#ffb02e',x,.98,0,{glow:1})}PF.low=[low.geos()];
  const cs=['#e8413c','#2f74e0','#ffc91f','#35ad54','#8a4fd8','#ff8a1f','#12a5a0'],su=new B();cs.forEach((c,i)=>{const x=(i-3)*1.1,h=.65+(i%3)*.12;su.box(.95,h,.55,c,x,h/2,0).box(.97,.09,.57,'#fff1d0',x,h*.5,0).tor(.14,.035,'#3a2b2b',x,h,0,{arc:Math.PI})});PF.low.push(su.geos());
  const hi=new B();for(const s of[-1,1])hi.cyl(.13,.16,3.3,'#ffffff',s*4,1.65,0).sph(.24,'#ffc91f',s*4,3.4,0);for(let i=0;i<12;i++){const c=['#e8413c','#ffffff','#2f74e0'][i%3];hi.box(.655,1.1,.12,c,-3.6+i*.655,2.45,0).add(new T3.ConeGeometry(.33,.42,3),c,-3.6+i*.655,1.72,0,{rx:Math.PI,sz:.25})}PF.high=[hi.geos()];
  PF.block=[PF.post,PF.phone];
  PF.star=new B().shape(starPts(.5),.2,'#ffc91f',0,0,0,{glow:1}).shape(starPts(.34),.26,'#ffe680',0,0,0,{glow:1}).geos();
  PF.balloon=new B().sph(.62,'#ff4f7e',0,.45,0,{sy:1.15}).sph(.16,'#ffd0de',-.22,.75,.45).add(new T3.ConeGeometry(.12,.16,8),'#ff4f7e',0,-.3,0).cyl(.02,.02,.6,'#ffffff',0,-.65,0,{n:5}).box(.5,.42,.5,'#ffc91f',0,-1.1,0).box(.52,.44,.12,'#e8413c',0,-1.1,0).geos();
  PF.energy=new B().shape(boltPts(.62),.2,'#1fe0ff',0,0,0,{glow:1}).tor(.72,.07,'#ffffff',0,0,0,{glow:1,n:24}).geos();
  PF.boost=new B().pill(.3,.6,'#ffffff',0,0,0).add(new T3.ConeGeometry(.31,.5,14),'#e8413c',0,.72,0).sph(.14,'#2fc2ff',0,.15,.24).add(new T3.ConeGeometry(.24,.6,10),'#ffb21f',0,-.85,0,{rx:Math.PI,glow:1}).box(.95,.35,.1,'#e8413c',0,-.4,0).box(.1,.35,.95,'#e8413c',0,-.4,0).geos();
}
let scene,camera,renderer,pScene,pCam,sky,skyline,clouds,road,paves,grounds,sunL,hemi,starsSky,scenery=[],nextScene=0,placeNow=0,placeNext=0,turn=0,quality=1.5;
const cur={};
function canvasTex(w,h,f){const c=document.createElement('canvas');c.width=w;c.height=h;f(c.getContext('2d'),w,h);const t=new T3.CanvasTexture(c);t.colorSpace=T3.SRGBColorSpace;t.anisotropy=4;return t}
function init3D(canvas){
  renderer=new T3.WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'});renderer.setScissorTest(true);
  scene=new T3.Scene();camera=new T3.PerspectiveCamera(58,1,.1,400);scene.fog=new T3.Fog('#d7f0fb',38,96);
  hemi=new T3.HemisphereLight('#ffffff','#8f9a80',1.7);sunL=new T3.DirectionalLight('#fff2d8',2.2);sunL.position.set(5,10,9);scene.add(hemi,sunL);
  sky=new T3.Mesh(new T3.SphereGeometry(300,20,14),new T3.ShaderMaterial({side:T3.BackSide,depthWrite:false,fog:false,uniforms:{a:{value:new T3.Color()},b:{value:new T3.Color()}},vertexShader:'varying float h;void main(){h=normalize(position).y;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',fragmentShader:'uniform vec3 a;uniform vec3 b;varying float h;void main(){gl_FragColor=vec4(mix(b,a,smoothstep(0.02,.42,h)),1.);\n#include <colorspace_fragment>\n}'}));sky.frustumCulled=false;sky.renderOrder=-2;scene.add(sky);
  const flat=o=>new T3.MeshBasicMaterial({fog:false,...o});
  skyline=new T3.Mesh((()=>{const b=new B();for(let i=0;i<90;i++){const a=i/90*6.283,h=6+rnd()*16;b.box(8+rnd()*8,h,3,'#ffffff',Math.sin(a)*190,h/2-9,Math.cos(a)*190,{ry:a});if(i%15===4)b.add(new T3.ConeGeometry(7,46,4),'#ffffff',Math.sin(a)*195,14,Math.cos(a)*195);if(i%15===10)b.cap(12,'#ffffff',Math.sin(a)*195,8,Math.cos(a)*195).cyl(1,1,10,'#ffffff',Math.sin(a)*195,24,Math.cos(a)*195)}return b.geos()[0]})(),flat({color:'#a9c8dc'}));skyline.renderOrder=-1;scene.add(skyline);
  clouds=new T3.Mesh((()=>{const b=new B();for(let i=0;i<16;i++){const a=i/16*6.283+rnd()*.2,y=34+rnd()*38;for(let k=0;k<4;k++)b.sph(6+rnd()*5,'#ffffff',Math.sin(a+k*.045)*170,y+rnd()*3,Math.cos(a+k*.045)*170,{sy:.5,n:10,m:7})}return b.geos()[0]})(),flat({transparent:true,opacity:.9}));clouds.renderOrder=-1;scene.add(clouds);
  starsSky=new T3.Points(new T3.BufferGeometry().setAttribute('position',new T3.Float32BufferAttribute(Array.from({length:260},()=>{const a=rnd()*6.283,e=.12+rnd()*1.1;return[Math.sin(a)*Math.cos(e)*250,Math.sin(e)*250,Math.cos(a)*Math.cos(e)*250]}).flat(),3)),new T3.PointsMaterial({color:'#fff',size:2.4,sizeAttenuation:false,fog:false,transparent:true}));starsSky.frustumCulled=false;scene.add(starsSky);
  const plane=(w,x,y,m)=>{const q=new T3.PlaneGeometry(w,112,1,64).rotateX(-Math.PI/2);const o=new T3.Mesh(q,bendy(m));o.position.set(x,y,-44);o.frustumCulled=false;scene.add(o);return o};
  const rt=canvasTex(256,256,(c,w,h)=>{c.fillStyle='#f4f4f4';c.fillRect(0,0,w,h);for(let i=0;i<900;i++){c.fillStyle=Math.random()<.5?'#fff':'#dedede';c.fillRect(Math.random()*w,Math.random()*h,2,2)}c.fillStyle='#fff8d8';for(const x of[.3625,.6375]){c.fillStyle='#ffffff';c.fillRect(w*x-3,20,6,120)}c.fillStyle='#ffd84a';c.fillRect(3,0,6,h);c.fillRect(w-9,0,6,h)});
  rt.wrapS=rt.wrapT=T3.RepeatWrapping;rt.repeat.set(1,14);road=plane(8,0,0,new T3.MeshLambertMaterial({map:rt}));
  const pt=canvasTex(128,128,(c,w,h)=>{c.fillStyle='#fff';c.fillRect(0,0,w,h);c.fillStyle='#ececec';c.fillRect(0,0,64,64);c.fillRect(64,64,64,64);c.strokeStyle='#c4c4c4';c.lineWidth=3;c.strokeRect(0,0,64,64);c.strokeRect(64,64,64,64)});pt.wrapS=pt.wrapT=T3.RepeatWrapping;pt.repeat.set(2,56);
  const pm=new T3.MeshLambertMaterial({map:pt});paves=[plane(3.4,-5.7,.06,pm),plane(3.4,5.7,.06,pm)];
  const gt=canvasTex(128,128,(c,w,h)=>{c.fillStyle='#fff';c.fillRect(0,0,w,h);for(let i=0;i<40;i++){c.fillStyle=i%2?'#f0f0f0':'#e2e2e2';c.fillRect(Math.random()*w,Math.random()*h,18,5)}});gt.wrapS=gt.wrapT=T3.RepeatWrapping;gt.repeat.set(24,14);
  const gm=new T3.MeshLambertMaterial({map:gt});grounds=[plane(200,0,-.08,gm)];
  pScene=new T3.Scene();pScene.add(new T3.HemisphereLight('#ffffff','#c9c2d8',2.2));const pl=new T3.DirectionalLight('#fff',1.9);pl.position.set(2,4,5);pScene.add(pl);pCam=new T3.PerspectiveCamera(30,1,.1,50);
  buildWorld();for(const k of['top','low','ground','pave','road','sky'])cur[k]=new T3.Color(PLACES[0][k]);cur.sun=PLACES[0].sun;cur.night=0;
}
function addProp(geos,x,y,d,ry=0,extra){const m=fromGeos(geos);m.position.set(x,y,0);m.rotation.y=ry;m.userData={d,...extra};scene.add(m);scenery.push(m);return m}
function dress(d,P,k){ // one slice of street, both sides
  if(save.xmas&&k%3===0){const s=k%2?1:-1;addProp(PF.xtree,s*6.9,0,d+5)}
  for(const s of[-1,1]){const face=s<0?Math.PI/2:-Math.PI/2,r=Math.random(),any=a=>a[Math.random()*a.length|0];
    if(P==='west'){if(r<.2)addProp(PF.bus,s*10,0,d,face);else if(r<.42)addProp(any(PF.tree),s*9.5,0,d);else addProp(any(PF.stone),s*12.5,0,d,face);if((k+(s>0))%2)addProp(PF.lamp,s*6.6,0,d);else if(r>.6)addProp(PF.phone,s*6.3,0,d+3,face)}
    if(P==='bridge'){addProp(PF.rail,s*7.3,0,d,Math.PI/2);if(k%3===0)addProp(PF.lamp,s*7.2,0,d);if(r<.4)addProp(any(PF.boat),s*(16+Math.random()*16),-.1,d,Math.PI/2+(Math.random()-.5))}
    if(P==='camden'){addProp(any(PF.shop),s*12,0,d,face);if(r<.45)addProp(any(PF.stall),s*6.6,0,d,face);else if(r<.7)addProp(PF.lamp,s*6.6,0,d);if(s>0&&k%2===0)addProp(PF.bunt,0,0,d)}
    if(P==='notting'){addProp(any(PF.terr),s*12.3,0,d,face);if(r<.42)addProp(any(PF.pink),s*6.7,0,d+2);else if(r<.55)addProp(PF.taxi,s*8.2,0,d,Math.PI/2);else if(r<.72)addProp(PF.post,s*6.3,0,d,face)}
    if(P==='park'){if(r<.16)addProp(PF.pond,s*14,0,d,Math.PI/2);else addProp(any(r<.55?PF.big:PF.tree),s*(9+Math.random()*4),0,d);addProp(any(PF.tree),s*(17+Math.random()*7),0,d+4);if(r>.72)addProp(PF.deck,s*6.8,0,d+3,face);else if(r>.55)addProp(PF.squ,s*6.2,0,d+3,Math.random()*6)}
    if(P==='green'){if(r<.5)addProp(any(PF.housen),s*12.5,0,d,face);else addProp(any(PF.dark),s*10,0,d);if((k+(s>0))%2)addProp(PF.lampN,s*6.5,0,d)}}
}
function gate(d,p){ // overhead sign at the start of each place
  const t=canvasTex(1024,256,(c,w,h)=>{c.fillStyle='#ffffff';c.roundRect(6,6,w-12,h-12,46);c.fill();c.lineWidth=18;c.strokeStyle='#e8413c';c.stroke();c.fillStyle='#23304f';let z=150;c.textAlign='center';c.textBaseline='middle';do{c.font=`bold ${z}px "Arial Rounded MT Bold","Trebuchet MS",Verdana,sans-serif`;z-=6}while(c.measureText(p.name).width>w-110);c.fillText(p.name,w/2,h/2+8)});
  const g=addProp(new B().cyl(.18,.24,7,'#23304f',-4.8,3.5,0).cyl(.18,.24,7,'#23304f',4.8,3.5,0).box(10,.3,.3,'#23304f',0,7,0).geos(),0,0,d);
  const m=new T3.Mesh(new T3.PlaneGeometry(8,2),bendy(new T3.MeshBasicMaterial({map:t,transparent:true})));m.position.set(0,5.8,.2);m.frustumCulled=false;g.add(m);g.userData.tex=t;
  const L=d+16;if(p.id==='west'){addProp(PF.clock,-17,0,L);addProp(PF.wheelb,22,0,L+14);addProp(PF.wheel,22,12.5,L+14,0,{spin:.35})}
  if(p.id==='bridge')addProp(PF.towers,0,0,L);if(p.id==='green'){addProp(PF.dome,-16,2.5,L);addProp(PF.ship,20,0,L+12,-.5)}
}
function clearWorld(){scenery.forEach(m=>drop(m));scenery=[]}
function drop(m){scene.remove(m);if(m.userData.tex){m.userData.tex.dispose()}}
function startWorld(p){clearWorld();placeNow=placeNext=p;nextScene=-6;const P=PLACES[p];for(const k of['top','low','ground','pave','road','sky'])cur[k].set(P[k]);cur.sun=P.sun;cur.night=P.night?1:0;gate(30,P)}
const LEN=60;
function moveWorld(dist,dt,now){
  const D=dist*LEN;while(nextScene<D+92){const k=Math.round(nextScene/9);dress(nextScene,PLACES[placeNext].id,k);nextScene+=9}
  scenery=scenery.filter(m=>{const z=-(m.userData.d-D);m.position.z=z;if(m.userData.spin)m.rotation.z+=m.userData.spin*dt;if(z>16){drop(m);return false}return true});
  const ramp=Math.min(1,dist*2.2);U.bend.value=ramp*.0042*(Math.sin(dist*1.5)+.7*Math.sin(dist*3.3+1));U.hill.value=-.0009+ramp*.0011*Math.sin(dist*2.1+.6);
  turn+=U.bend.value*dt*9;skyline.rotation.y=turn;clouds.rotation.y=turn+now*.004;
  road.material.map.offset.y=(D/8)%1;paves[0].material.map.offset.y=(D/2)%1;grounds[0].material.map.offset.y=(D/8)%1;
  const P=PLACES[placeNow],q=Math.min(1,dt*1.3);for(const k of['top','low','ground','pave','road','sky'])cur[k].lerp(tmpC.set(P[k]),q);cur.sun+=(P.sun-cur.sun)*q;cur.night+=((P.night?1:0)-cur.night)*q;
  sky.material.uniforms.a.value.copy(cur.top);sky.material.uniforms.b.value.copy(cur.low);scene.fog.color.copy(cur.low);road.material.color.copy(cur.road);paves[0].material.color.copy(cur.pave);grounds[0].material.color.copy(cur.ground);skyline.material.color.copy(cur.sky);
  sunL.intensity=cur.sun;hemi.intensity=1.7-.5*cur.night;starsSky.material.opacity=cur.night;starsSky.visible=cur.night>.05;clouds.material.opacity=.92-.75*cur.night;
}

/* ---------- music: a small original loop ---------- */
let mNext=0,mStep=0;const MEL=[0,4,7,9,7,4,2,4,0,4,7,12,9,7,4,2,5,9,12,9,7,5,4,2,7,11,14,11,9,7,4,2],BASS=[0,0,5,7];
function music(){if(!ac||!save.music||mode!=='play'){mNext=0;return}const t=ac.currentTime;if(!mNext)mNext=t+.05;const len=boosting()?.135:.17,f=s=>261.6*2**(s/12);
  while(mNext<t+.15){const w=mNext-t,i=mStep%32;if(i%2===0||mStep%3===0)tone(f(MEL[i]),.16,'triangle',.035,w);if(i%4===0)tone(f(BASS[i>>3]-24),.22,'sine',.09,w);if(i%4===2)tone(1900,.03,'square',.008,w);mStep++;mNext+=len}}
const boosting=()=>lastNow<boostUntil;

/* ---------- portraits on the menus ---------- */
let ports=[],portI=0;const charCache=new Map();
function charFor(l){const k=JSON.stringify(l);let c=charCache.get(k);if(!c){if(charCache.size>70){const f=charCache.keys().next().value;charCache.get(f).root.traverse(o=>o.geometry?.dispose());charCache.delete(f)}c=makeChar(l);charCache.set(k,c)}return c}
function port(canvas,l,o={}){if(!canvas.dataset.s){canvas.dataset.s=1;if(!o.keep){canvas.width=o.w||260;canvas.height=o.h||280}}ports=ports.filter(p=>p.canvas!==canvas);ports.push({canvas,l,...o})}
function drawPort(p,now){
  if(!p.canvas.isConnected)return;const pr=renderer.getPixelRatio(),w=Math.min(W,p.canvas.width/pr),h=Math.min(H,p.canvas.height/pr),c=charFor(p.l),ad=CHARS.find(q=>q.id===p.l.char)?.adult;
  pose(c,{t:now,run:0,idle:!p.cheer,cheer:p.cheer,wave:p.wave,hop:0});c.body.scale.set(1,1,1);if(c.trail){c.trail.visible=true}
  c.root.rotation.y=Math.PI+(p.back?Math.PI*.82:Math.sin(now*.9)*.45);c.root.position.x=0;pScene.add(c.root);
  const z=p.zoom?3.9:p.cheer?7.1:6.4,y=p.zoom?(ad?2.15:1.95):p.cheer?1.5:1.25;pCam.aspect=w/h;pCam.position.set(0,y+.15,z*(ad&&!p.zoom?1.12:1));pCam.lookAt(0,y,0);pCam.updateProjectionMatrix();
  const b=U.bend.value,hi=U.hill.value;U.bend.value=U.hill.value=0;renderer.setClearColor(0,0);renderer.setViewport(0,0,w,h);renderer.setScissor(0,0,w,h);renderer.clear();renderer.render(pScene,pCam);U.bend.value=b;U.hill.value=hi;
  const q=p.canvas.getContext('2d'),el=renderer.domElement;q.clearRect(0,0,p.canvas.width,p.canvas.height);q.drawImage(el,0,el.height-h*pr,w*pr,h*pr,0,0,p.canvas.width,p.canvas.height);
  pScene.remove(c.root);c.root.rotation.y=0;
}
const mk=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};

/* ---------- menus ---------- */
const PANELS=['home','edit','shop','tour','next','done','awards','off','move','stretch','mvDone'];let panel='home';
function show(id){panel=id;ports=[];for(const p of PANELS)$(p).classList.toggle('on',p===id);$('exit').style.display=id?'none':'block';if(id)$(id).scrollTop=0}
function faceCard(p,sel,click){const d=mk('div','pl'),b=mk('button','face'),c=mk('canvas');b.append(c,mk('span','nm',nameOf(p)),mk('span','st','★ '+p.stars));b.setAttribute('aria-pressed',!!sel);b.onclick=click;d.append(b);port(c,look(p),{wave:sel});return d}
function home(){
  mode='menu';stopCamera();useCam=false;try{speechSynthesis.cancel()}catch(e){}players=[];clearItems();bits=[];
  if(mv)return moveHome();show('home');
  const R=$('roster');R.textContent='';
  for(const p of save.players){const on=save.pick.includes(p.id),d=faceCard(p,on,()=>{save.pick=on?save.pick.filter(i=>i!==p.id):[...save.pick,p.id].slice(-2);store();home()});
    const e=mk('button','ed',p.stars>=CFG.price?'Change ★ Shop':'Change');e.setAttribute('aria-label','Change '+nameOf(p));e.onclick=()=>edit(p);d.append(e);R.append(d)}
  if(save.players.length<12){const d=mk('div','pl add'),b=mk('button','face');b.append(mk('span','','+'),'Add player');b.onclick=()=>{const i=save.players.length,p=newP(CHARS[i%6].id,'big',COLOURS[(i*3+1)%8][1]);save.players.push(p);store();edit(p)};d.append(b);R.append(d)}
  const k=save.pick.length;$('tip').textContent=k===2?'Two players, side by side':k===1?'One player':'Tap one or two players';$('play').disabled=!k;$('keys').disabled=!k;
  $('tourBtn').textContent=save.tour?'Carry on tournament':'Tournament';$('tourBtn').disabled=save.players.length<2;
  $('xmas').setAttribute('aria-pressed',save.xmas);$('music').setAttribute('aria-pressed',save.music);
}
let ed=null;
function edit(p){ed=p;show('edit');$('edName').value=p.name;refreshEdit()}
function refreshEdit(){const p=ed;ports=[];port($('edBig'),look(p),{wave:1,keep:1});
  const C=$('edChars');C.textContent='';for(const c of CHARS){const b=mk('button'),q=mk('canvas');b.append(q);b.setAttribute('aria-label',c.label);b.title=c.label;b.setAttribute('aria-pressed',p.char===c.id);b.onclick=()=>{p.char=c.id;if(c.adult)p.level='adult';else if(p.level==='adult')p.level='big';store();refreshEdit()};C.append(b);port(q,{char:c.id,color:p.color,worn:{}},{zoom:1,w:152,h:164})}
  const K=$('edCols');K.textContent='';for(const[nm,c]of COLOURS){const b=mk('button');b.style.background=c;b.setAttribute('aria-label',nm);b.title=nm;b.setAttribute('aria-pressed',p.color===c);b.onclick=()=>{p.color=c;store();refreshEdit()};K.append(b)}
  const L=$('edLevel');L.textContent='';for(const l in CFG.levels){const b=mk('button','',CFG.levels[l].name);b.setAttribute('aria-pressed',p.level===l);b.onclick=()=>{p.level=l;store();refreshEdit()};L.append(b)}
  const I=$('edInfo');I.textContent='';const td=p.day===new Date().toDateString()?p.today:0;for(const s of['★ '+p.stars,plural(td,'step')+' today',plural(p.steps,'step')+' in all',plural(p.awards.length,'award')])I.append(mk('div','',s));$('edDel').hidden=save.players.length<2}
$('edName').oninput=e=>{ed.name=e.target.value.trim();store()};
$('edDone').onclick=()=>{shopBack=null;home()};$('edShop').onclick=()=>shop(ed,()=>edit(ed));
$('edDel').onclick=()=>{if(!confirm(`Remove ${nameOf(ed)} and their stars?`))return;save.players=save.players.filter(p=>p!==ed);save.pick=save.pick.filter(i=>i!==ed.id);if(save.tour?.ids.includes(ed.id))save.tour=null;store();home()};
let shopBack=null,sp=null;
function shop(p,back,msg){sp=p;shopBack=back;show('shop');$('shName').textContent=nameOf(p);$('shStars').textContent='★ '+p.stars;
  $('shMsg').textContent=msg||(p.stars>=CFG.price?'Pick something!':`${CFG.price-p.stars} more stars for the next one`);port($('shBig'),look(p),{wave:1,keep:1});
  const G=$('shItems');G.textContent='';for(const it of SHOP){const own=p.owned.includes(it.id),on=p.worn[it.slot]===it.id,can=p.stars>=CFG.price,b=mk('button'),c=mk('canvas');b.append(c,mk('span','',it.name),mk('br'),mk('b','',on?'Wearing':own?'Tap to wear':'★ '+CFG.price));b.setAttribute('aria-pressed',on);if(!own&&!can)b.setAttribute('aria-disabled',true);
    port(c,{char:p.char,color:p.color,worn:{[it.slot]:it.id}},{w:200,h:200,zoom:it.slot==='head'||it.slot==='face',back:it.slot==='back'||it.slot==='trail'});
    b.onclick=()=>{initAudio();if(!own){if(!can){tone(300,.15);return shop(p,shopBack,`${plural(CFG.price-p.stars,'more star')} needed`)}p.stars-=CFG.price;p.owned.push(it.id);p.worn[it.slot]=it.id;[659,784,1047].forEach((f,i)=>tone(f,.25,'triangle',.15,i*.1));say(it.name+'! Lovely!')}else if(on)delete p.worn[it.slot];else p.worn[it.slot]=it.id;store();const y=$('shop').scrollTop;shop(p,shopBack);$('shop').scrollTop=y};G.append(b)}}
$('shDone').onclick=()=>shopBack?shopBack():home();

/* ---------- tournament ---------- */
let ts={ids:null,rounds:2,final:true};
function tourSetup(){show('tour');ts.ids=(ts.ids||save.players.map(p=>p.id)).filter(who);const R=$('tRoster');R.textContent='';
  for(const p of save.players){const on=ts.ids.includes(p.id);R.append(faceCard(p,on,()=>{ts.ids=on?ts.ids.filter(i=>i!==p.id):[...ts.ids,p.id];tourSetup()}))}
  const Q=$('tRounds');Q.textContent='';for(const r of[1,2,3]){const b=mk('button','',plural(r,'turn')+' each');b.setAttribute('aria-pressed',ts.rounds===r);b.onclick=()=>{ts.rounds=r;tourSetup()};Q.append(b)}
  const f=$('tFinal');f.textContent=ts.final?'Finish with a final: yes':'Finish with a final: no';f.setAttribute('aria-pressed',ts.final);f.onclick=()=>{ts.final=!ts.final;tourSetup()};
  const k=ts.ids.length,h=Math.ceil(k/2)*ts.rounds+(ts.final&&k>2?1:0);$('tInfo').textContent=k<2?'Tap at least two players':`${plural(h,'race')}, about ${Math.ceil(h*1.9)} minutes. Everyone gets an award.`;$('tStart').disabled=$('tKeys').disabled=k<2}
function makeHeats(ids,rounds){ // everyone plays the same number of turns, with a new partner each time where possible
  const a=[...ids];for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}
  if(a.length%2)a.push(null);const out=[],m=a.length;
  for(let r=0;r<rounds;r++){for(let i=0;i<m/2;i++){const h=[a[i],a[m-1-i]].filter(Boolean);if(h.length)out.push(h)}a.splice(1,0,a.pop())}return out}
function finalists(t){const kids=t.ids.filter(i=>who(i).level!=='adult'),pool=kids.length>1?kids:t.ids;return[...pool].sort((a,b)=>t.st[b].stars-t.st[a].stars||t.st[b].steps-t.st[a].steps).slice(0,2)}
const zero=()=>({stars:0,steps:0,jumps:0,ducks:0,high:0,energy:0,clear:0});
function tourStart(keys){initAudio();save.tour={ids:[...ts.ids],heats:makeHeats(ts.ids,ts.rounds),i:0,final:ts.final&&ts.ids.length>2,st:Object.fromEntries(ts.ids.map(i=>[i,zero()])),seed:1+(Math.random()*1e6|0),champ:null,keys};store();nextUp()}
function nextUp(){const t=save.tour;if(t.i>=t.heats.length){if(t.final&&!t.finalSet){t.finalSet=true;t.heats.push(finalists(t));store()}else return awards()}
  mode='menu';players=[];clearItems();show('next');const h=t.heats[t.i],isF=t.finalSet&&t.i===t.heats.length-1;$('nxNo').textContent=isF?'':`Race ${t.i+1} of ${t.heats.length+(t.final&&!t.finalSet?1:0)}`;
  const names=h.map(i=>nameOf(who(i)));$('nxTitle').textContent=isF?'The final!':'Next up';const Wd=$('nxWho');Wd.textContent='';for(const i of h){const p=who(i),d=mk('div','res'),c=mk('canvas');d.style.setProperty('--k',p.color);d.append(c,mk('span','nm',nameOf(p)));Wd.append(d);port(c,look(p),{wave:1})}
  const q=t.heats[t.i+1];$('nxDeck').textContent=q?'Get ready: '+q.map(i=>nameOf(who(i))).join(' and '):'';$('nxErr').textContent='';say((isF?'The final! ':'Next up, ')+names.join(' and '))}
function tourAdd(){const t=save.tour,isF=t.finalSet&&t.i===t.heats.length-1;for(const p of players){const s=t.st[p.who.id];for(const k in s)s[k]+=p.s[k]}
  if(isF){const m=Math.max(...players.map(p=>p.s.stars));t.champ=players.filter(p=>p.s.stars===m).map(p=>p.who.id)}t.i++;store()}
const AWARD=[['steps','Most steps','Happy Feet','step'],['jumps','Most jumps','Kangaroo','jump'],['high','Best catcher','Sky Catcher','catch'],['ducks','Best ducker','Limbo Legend','duck'],['clear','Obstacle ace','Obstacle Hopper','obstacle'],['stars','Most stars','Star Collector','star'],['energy','Most energy','Power Player','energy token']];
function giveAwards(t){const out={},v=(i,k)=>t.st[i][k];const best=AWARD.map(a=>[a,Math.max(...t.ids.map(i=>v(i,a[0])))]).filter(b=>b[1]>0);
  const lab=(a,i)=>{const k=v(i,a[0]);return a[3]==='catch'?`${k} ${k===1?'catch':'catches'}`:plural(k,a[3])};
  for(const[a,m]of best){const i=t.ids.find(i=>!out[i]&&v(i,a[0])===m);if(i)out[i]=[a[1],lab(a,i)]}
  const used={};for(const i of t.ids)if(!out[i]){const r=best.map(([a,m])=>[a,v(i,a[0])/m-(used[a[0]]||0)*.5]).sort((x,y)=>y[1]-x[1])[0];if(r&&v(i,r[0][0])>0){used[r[0][0]]=(used[r[0][0]]||0)+1;out[i]=[r[0][2],lab(r[0],i)]}else out[i]=['Great Team Player','Thank you for playing']}return out}
function awards(){const t=save.tour,a=giveAwards(t);show('awards');mode='menu';players=[];const ch=t.champ||[];
  $('aTitle').textContent=ch.length?`${ch.map(i=>nameOf(who(i))).join(' and ')} ${ch.length>1?'share':'wins'} the cup!`:'Everyone is a star!';const R=$('aRes');R.textContent='';
  for(const i of[...t.ids].sort((x,y)=>ch.includes(y)-ch.includes(x))){const p=who(i),d=mk('div','res'),c=mk('canvas');d.style.setProperty('--k',ch.includes(i)?'#ffc531':p.color);d.append(c,mk('span','nm',nameOf(p)));if(ch.includes(i))d.append(mk('span','ti','🏆 Champion'));d.append(mk('b','ti','🏅 '+a[i][0]),mk('span','',a[i][1]),mk('br'));if(!/step/.test(a[i][1]))d.append(mk('span','',plural(t.st[i].steps,'step')));R.append(d);port(c,look(p),{cheer:1});
    if(!t.given){p.awards.push(a[i][0]);if(ch.includes(i))p.awards.push('Champion')}}
  t.given=true;store();confetti();fanfare();say((ch.length?$('aTitle').textContent+' ':'')+t.ids.map(i=>`${nameOf(who(i))}, ${a[i][0]}`).join('. ')+(save.xmas?'. Merry Christmas everyone!':''))}
const fanfare=()=>[523,659,784,1047].forEach((f,i)=>tone(f,.3,'triangle',.16,i*.13));
function confetti(){for(let i=0;i<110;i++)bits.push({x:Math.random()*W,y:-Math.random()*H*.7,vx:(Math.random()-.5)*60,vy:90+Math.random()*150,c:COLOURS[i%8][1],r:4+Math.random()*7,life:8,conf:1})}

/* ---------- a race ---------- */
let bag=[];
function toReady(ids,opt={}){
  heat=opt;n=ids.length;total=opt.tour?CFG.heatSeconds:CFG.roundSeconds;seed=opt.seed||1+(Math.random()*2e9|0);
  players=ids.map((id,i)=>{const w=who(id),c=makeChar(look(w));scene.add(c.root);c.root.visible=false;return{i,who:w,name:nameOf(w),col:w.color,c,m:new Mover(),x:0,s:zero(),L:CFG.levels[w.level],hop:-9,wob:-9,squash:-9,pow:0,superT:-9,stepped:0}});
  for(let i=0;i<3;i++){if(!bag.length)bag=[0,1,2,3,4,5].sort(()=>Math.random()-.5);route[i]=bag.pop()}
  show(null);readyHold=0;poses=[];bits=[];clearItems();dist=0;speedNow=1;boostUntil=-9;startWorld(route[0]);
  if(useCam){mode='ready';say(n===2?`${players[0].name} on the left, ${players[1].name} on the right. Hands up to start!`:'Stand back. Hands up to start!')}else toCount();
}
function clearItems(){items.forEach(i=>scene.remove(i.mesh));items=[]}
function dropChars(){players.forEach(p=>{scene.remove(p.c.root);p.c.root.traverse(o=>o.geometry?.dispose())})}
function toCount(){mode='count';countT=3.6;players.forEach(p=>p.m.samples=[]);tone(520,.2)}
function toPlay(){const now=performance.now()/1000;players.forEach(p=>{p.m.setBase();p.m.reset();p.m.seen=now});timeLeft=total;leg=0;pending=null;lastBoost=-9;plan=['stars','balloon','low','energy','bar'];nextAt=.05;mode='play';
  banner={t:PLACES[route[0]].name,until:now+3.5};say(PLACES[route[0]].name+'! Run!');tone(784,.35)}
const lanes=()=>n===1&&!heat.tour;
const easy=()=>players.map(p=>p.L).sort((a,b)=>b.travel-a.travel)[0];
function addItem(type,lane,z,o={}){const f={star:PF.star,balloon:PF.balloon,energy:PF.energy,boost:PF.boost,low:PF.low,bar:PF.high,block:PF.block}[type],geo=Array.isArray(f[0])?f[rand()*f.length|0]:f,mesh=fromGeos(geo);mesh.position.set(lane*2.2,0,-z*LEN);
  const sh=['star','balloon','energy','boost'].includes(type)?new T3.Mesh(SHG,SHM):null;if(sh){sh.position.y=.03;sh.frustumCulled=false;mesh.add(sh)}if(type==='star')mesh.children[0].scale.setScalar(.9);scene.add(mesh);items.push({type,lane,z,res:[],cue:false,mesh,sh,...o})}
const bagOf=()=>['stars','stars','stars','balloon','balloon','energy','energy','low','low','bar','bar','boost',...(lanes()?['block','block','block']:[])];
function spawn(){let k=plan.shift();const list=bagOf();if(!k)do k=list[rand()*list.length|0];while((k===spawn.last&&k!=='stars')||(k==='boost'&&total-timeLeft-lastBoost<20));
  spawn.last=k;const ln=()=>lanes()?(rand()*3|0)-1:0,l=ln(),z=1.25;
  if(k==='stars'){let q=l;for(let i=0;i<5;i++){addItem('star',q,z+i*.08);if(lanes()&&i===2&&q!==0)q=0}return .1}
  if(k==='balloon'){addItem('star',l,z-.09);addItem('balloon',l,z,{high:1});addItem('star',l,z+.09);return 0}
  if(k==='energy'){addItem('energy',l,z,rand()<.4?{high:1}:{});return -.12}
  if(k==='boost'){lastBoost=total-timeLeft;addItem('boost',l,z,{high:1});return .15}
  if(k==='block'){const free=l===0?(rand()<.5?-1:1):0;addItem('block',l,z);for(let i=0;i<3;i++)addItem('star',free,z-.08+i*.08);return 0}
  addItem(k,0,z);return 0}
function screenOf(p,up=1.3){const v=new T3.Vector3(p.x*2.2,up+p.c.root.position.y,0).project(camera),w=W/n;return{x:p.i*w+(v.x+1)/2*w,y:(1-v.y)/2*H}}
function burst(p,c,k=8){const s=screenOf(p);for(let i=0;i<k;i++){const a=Math.random()*6.28,q=80+Math.random()*220;bits.push({x:s.x,y:s.y,vx:Math.cos(a)*q,vy:Math.sin(a)*q-90,c,r:4+Math.random()*6,life:.7,star:i%2})}}
const isSuper=(p,now)=>now<p.superT;
function gain(p,k,now,txt){k*=isSuper(p,now)?2:1;p.s.stars+=k;burst(p,'#ffc531',k>1?14:6);const s=screenOf(p,2.6);bits.push({x:s.x,y:s.y,vx:0,vy:-70,txt:'+'+k,c:'#fff',r:k>1?46:32,life:.8});tone(k>1?880:1040+Math.min(p.s.stars%5,4)*90,.16)}
function power(p,k,now){if(isSuper(p,now))return;p.pow+=k;if(p.pow>=5){p.pow=0;p.superT=now+8;say(`${p.name}, super power!`);[440,660,880,1320].forEach((f,i)=>tone(f,.2,'square',.05,i*.07));burst(p,'#1fe0ff',22)}}
function step(dt,now){
  const E=easy(),bo=boosting();let sp=1;if(useCam){const c=players.reduce((a,p)=>a+p.m.cadence,0)/n;sp=Math.min(1.25,.75+c*.17)}if(bo)sp*=1.75;
  speedNow+=(sp-speedNow)*Math.min(1,dt*(bo?4:2));const v=speedNow/E.travel;dist+=v*dt;timeLeft-=dt;
  const el=total-timeLeft;if(leg<2&&el>total/3*(leg+1)-5){leg++;placeNext=route[leg];pending={d:Math.max(nextScene,dist*LEN+84),p:route[leg]};nextScene=pending.d+9;gate(pending.d,PLACES[pending.p])}
  if(pending&&dist*LEN>pending.d-26){placeNow=pending.p;banner={t:PLACES[pending.p].name,until:now+3.5};say('Next stop, '+PLACES[pending.p].name+'!');pending=null}
  if(dist>=nextAt&&timeLeft>E.travel*1.2){const k=spawn();nextAt=dist+E.gap+k}
  for(const it of items){it.z-=v*dt;const tth=it.z/v,ob=['low','bar','block'].includes(it.type);
    if(!it.cue&&(ob||it.high)&&tth<E.window+.4){it.cue=true;if(!bo||it.high){flash={type:it.type==='bar'?'down':it.type==='block'?'side':'up',lane:it.lane,until:now+1.3};say(it.type==='bar'?'Duck!':it.type==='block'?'Step!':it.high?'Jump and catch!':'Jump!')}}
    for(const p of players){const i=p.i;if(it.res[i])continue;const m=p.m,wn=p.L.window,away=useCam&&now-m.seen>1.5,sup=isSuper(p,now);
      if(!ob){if(tth<.12){const near=m.lane===it.lane||sup,up=!it.high||now-m.lastJump<wn||sup;
          if(!away&&near&&up){it.res[i]='got';if(it.high){p.hop=now;p.s.high++}if(it.type==='star')gain(p,1,now);if(it.type==='balloon')gain(p,5,now);if(it.type==='energy'){p.s.energy++;power(p,1,now);burst(p,'#1fe0ff',12);tone(700,.25,'sawtooth',.05,0,1400)}
            if(it.type==='boost'){boostUntil=now+4.5;gain(p,3,now);say('Speed boost!');tone(200,.8,'sawtooth',.07,0,1200)}}
          else if(tth<-.18)it.res[i]='miss'}}
      else if(tth<.18){const safe=bo||now<boostUntil+.7||sup,good=it.type==='low'?now-m.lastJump<wn:it.type==='bar'?now-m.lastDuck<wn:m.lane!==it.lane;
        if(good||safe){it.res[i]=good?'ok':'smash';if(good){p.s.clear++;if(it.type==='low')p.hop=now;if(it.type==='bar')p.squash=now;if(it.type!=='block')gain(p,3,now)}else burst(p,'#ffffff',14)}
        else if(tth<-.18){it.res[i]=away?'skip':'bump';if(!away){p.wob=now;tone(210,.3,'sine',.2,0,120)}}}}}
  items=items.filter(it=>{if(it.z<-.2){scene.remove(it.mesh);return false}return true});
  if(mv&&useCam&&players[0]){const m=players[0].m;if(now-m.seen<.6&&(m.cadence>=.5||now-m.lastJump<1||now-m.lastDuck<1)){mvMoving+=dt;if(mvMoving-mvSent>=20)moveSend()}}
  for(const p of players){p.x+=(p.m.lane-p.x)*Math.min(1,dt*10);p.s.steps=p.m.steps;p.s.jumps=p.m.jumps;p.s.ducks=p.m.ducks;const every=p.who.level==='adult'?24:14;if(p.m.steps-p.stepped>=every){p.stepped+=every;power(p,1,now)}}
  if(timeLeft<=0)finish()}
function resultCard(p){const w=p.who,d=mk('div','res'),c=mk('canvas');d.style.setProperty('--k',w.color);d.append(c,mk('span','nm',nameOf(w)),mk('span','n','★ '+p.s.stars));
  d.append(mk('span','',(useCam?plural(p.s.steps,'step')+', ':'')+plural(p.s.jumps,'jump')+', '+plural(p.s.ducks,'duck')));
  const b=mk('div','bar'),i=mk('i'),full=w.stars>=CFG.price;i.style.width=Math.min(100,w.stars/CFG.price*100)+'%';b.append(i);d.append(b);
  if(full){const s=mk('button','','🎁 Choose a present');s.onclick=()=>shop(w,()=>reDone());d.append(s)}else d.append(mk('span','',`🎁 ${plural(CFG.price-w.stars,'star')} to go`));port(c,look(w),{cheer:1});return d}
let lastDone=null;
function finish(){mode='done';idleOn=true;idleD=dist;doneAt=performance.now();for(const p of players){p.who.stars+=p.s.stars;addSteps(p.who,p.s.steps)}clearItems();dropChars();if(heat.tour)tourAdd();store();lastDone=players;reDone();confetti();fanfare();
  if(mv)return moveAfterRace();
  say('Well done! '+players.map(p=>`${p.name}, you got ${plural(p.s.stars,'star')}.`+(p.who.stars>=CFG.price?' You can choose a present!':'')).join(' '))}
function reDone(){show('done');mode='done';$('dTitle').textContent='Well done!';const R=$('dRes');R.textContent='';lastDone.forEach(p=>R.append(resultCard(p)));$('dGo').textContent=heat.tour?'Next':'Play again';$('dAgain').textContent=useCam&&!heat.tour?'Hands up to play again':'';$('dMsg').textContent='';readyHold=0}
function goAgain(){initAudio();if(heat.tour)return nextUp();toReady(lastDone.map(p=>p.who.id))}

/* ---------- drawing ---------- */
const SHG=new T3.CircleGeometry(.5,20).rotateX(-Math.PI/2),SHM=bendy(new T3.MeshBasicMaterial({color:'#101828',transparent:true,opacity:.28,depthWrite:false}));
let shadow,aura;
function resize(){W=innerWidth;H=innerHeight;const d=Math.min(devicePixelRatio||1,1.5);cv.width=W*d;cv.height=H*d;g.setTransform(d,0,0,d,0,0);renderer.setPixelRatio(Math.min(devicePixelRatio||1,quality));renderer.setSize(W,H,false)}
function view3D(now,dt){
  const k=Math.max(1,players.length),w=W/k,play=mode==='play';
  for(const it of items){const o=it.mesh,q=it.z*LEN;o.position.z=-q;const m=o.children[0];
    if(it.sh){const y=(it.high?3.35:1.05)+Math.sin(now*4+it.z*20)*.12;o.children.forEach(c=>{if(c!==it.sh){c.position.y=y;c.rotation.y=it.type==='balloon'?Math.sin(now*3)*.3:now*2.6+it.z*9;if(it.type==='boost')c.rotation.z=.35}})}}
  for(let i=0;i<k;i++){const p=players[i];
    for(const it of items)it.mesh.visible=!['got','smash'].includes(it.res[i]);
    players.forEach((q,j)=>q.c.root.visible=j===i);shadow.visible=aura.visible=false;
    let cx=0;if(p){const m=p.m,ht=now-Math.max(p.hop,m.lastJump),hop=ht<.7?Math.sin(ht/.7*Math.PI):0,wob=now-p.wob<.8?Math.sin(now*28)*.22*(1-(now-p.wob)/.8):0;p.run=(p.run||0)+dt*(play?11*speedNow:0);
      pose(p.c,{t:now,run:play?p.run:0,idle:!play,hop,duck:m.ducking||now-p.squash<.45||now-m.lastDuck<.35,tilt:wob-U.bend.value*28});p.c.root.position.x=p.x*2.2;p.c.root.rotation.y=play?0:0;
      shadow.visible=true;shadow.position.set(p.x*2.2,.035,0);shadow.scale.setScalar(1.6-hop*.5);if(isSuper(p,now)){aura.visible=true;aura.position.set(p.x*2.2,1.2+p.c.root.position.y,0);aura.scale.setScalar(1+Math.sin(now*9)*.05)}cx=p.x*1.3}
    const bo=boosting();camera.fov+=((k===2?60:56)+(bo?12:0)-camera.fov)*Math.min(1,dt*4);camera.aspect=w/H;camera.position.set(cx,4.3,7.2);camera.lookAt(cx*.85+U.bend.value*160,1.5,-7);camera.rotation.z-=U.bend.value*7;camera.updateProjectionMatrix();sky.position.copy(camera.position);starsSky.position.copy(camera.position);
    renderer.setViewport(i*w,0,w,H);renderer.setScissor(i*w,0,w,H);renderer.render(scene,camera)}
}
function ell(x,y,a,b,c){g.fillStyle=c;g.beginPath();g.ellipse(x,y,Math.abs(a),Math.abs(b),0,0,7);g.fill()}
function star(x,y,r,c='#ffc531'){g.beginPath();for(const[a,b]of starPts(r))g.lineTo(x+a,y-b);g.closePath();g.fillStyle=c;g.fill();g.lineWidth=Math.max(1.5,r*.12);g.lineJoin='round';g.strokeStyle='#23304f';g.stroke()}
function rr(x,y,w,h,r,c){g.fillStyle=c;g.beginPath();g.roundRect(x,y,w,h,r);g.fill()}
function text(s,x,y,size,c='#23304f',al='center',max){g.font=`bold ${size}px ui-rounded,"Arial Rounded MT Bold","Trebuchet MS",sans-serif`;g.textAlign=al;g.textBaseline='middle';g.fillStyle=c;g.fillText(s,x,y,max)}
function cam(x,y,w,h){ // mirrored camera view with dots
  g.save();g.beginPath();g.roundRect(x,y,w,h,14);g.clip();g.fillStyle='#23304f';g.fillRect(x,y,w,h);
  if(video.readyState>=2){g.save();g.translate(x+w,y);g.scale(-1,1);g.drawImage(video,0,0,w,h);g.restore()}
  for(const l of poses)for(const k of[11,12,23,24,25,26,27,28,15,16])if((l[k].visibility??1)>.5)ell(x+(1-l[k].x)*w,y+l[k].y*h,w*.008+2,w*.008+2,'#ffc531');
  if(n===2){g.fillStyle='rgba(255,255,255,.7)';g.fillRect(x+w/2-1.5,y,3,h)}
  g.restore();
}

function icon(type,x,y,r,lane){ell(x,y,r,r,'#fff8e9');g.lineWidth=r*.1;g.strokeStyle='#23304f';g.beginPath();g.arc(x,y,r,0,7);g.stroke();
  const dirs=type==='up'?[-Math.PI/2]:type==='down'?[Math.PI/2]:lane===0?[0,Math.PI]:[lane>0?Math.PI:0];
  for(const a of dirs){g.save();g.translate(x,y);if(dirs.length>1)g.translate(Math.cos(a)*r*.4,0);g.rotate(a);const k=dirs.length>1?.55:1;g.scale(k,k);g.fillStyle='#e8413c';g.beginPath();for(const[X,Y]of[[.65,0],[.05,-.55],[.05,-.22],[-.6,-.22],[-.6,.22],[.05,.22],[.05,.55]])g.lineTo(X*r,Y*r);g.fill();g.restore()}}
function hud(now){
  const w=Math.min(W*.36,420),x=W/2-w/2;rr(x-5,13,w+10,26,13,'#23304f');rr(x,18,Math.max(16,w*Math.max(0,timeLeft/total)),16,8,'#ffc531');
  const vw=W/n,s=Math.min(H*.052,vw*.062);
  for(const p of players){const x0=p.i*vw,sup=isSuper(p,now);
    rr(x0+12,50,s*6.4,s*3.1,s*.6,p.col);rr(x0+16,54,s*6.4-8,s*3.1-8,s*.5,'#fff8e9');text(p.name,x0+16+s*.3,54+s*.62,s*.8,'#23304f','left',s*5.4);star(x0+16+s*.85,54+s*1.95,s*.62);text(p.s.stars,x0+16+s*1.75,54+s*2.02,s*1.15,'#23304f','left');
    for(let i=0;i<5;i++){const on=sup||i<p.pow,bx=x0+30+s*.35+i*s*.82,by=58+s*3.9;g.save();g.translate(bx,by);g.beginPath();for(const[a,b]of boltPts(s*.55))g.lineTo(a,-b);g.closePath();g.fillStyle=on?'#1fe0ff':'rgba(255,255,255,.45)';g.fill();g.lineWidth=2.5;g.lineJoin='round';g.strokeStyle='#23304f';g.stroke();g.restore()}
    if(flash&&now<flash.until)icon(flash.type,x0+vw/2,H*.25,Math.min(H*.095,vw*.13),flash.lane);
    if(useCam&&now-p.m.seen>1.5){rr(x0+vw*.14,H*.44,vw*.72,H*.12,20,'#fff8e9');text(`${p.name}, come back into the picture!`,x0+vw/2,H*.5,Math.min(28,vw*.04),'#23304f','center',vw*.68)}}
  if(n===2){g.fillStyle='#fff8e9';g.fillRect(W/2-4,48,8,H)}
  if(banner&&now<banner.until&&!(flash&&now<flash.until)){const b=Math.min(H*.09,W*.06);g.font=`bold ${b}px sans-serif`;const tw=Math.min(W*.8,g.measureText(banner.t).width*1.15+b*1.4);rr(W/2-tw/2,H*.17,tw,b*1.6,b*.8,'#e8413c');rr(W/2-tw/2+7,H*.17+7,tw-14,b*1.6-14,b*.7,'#ffffff');text(banner.t,W/2,H*.17+b*.84,b*.9,'#23304f','center',tw-b)}
  if(boosting()){g.strokeStyle='rgba(255,255,255,.55)';g.lineWidth=4;for(let k=0;k<n;k++)for(let i=0;i<14;i++){const a=i*2.4+Math.floor(now*14)*.7,cx=(k+.5)*vw,r1=Math.min(vw,H)*(.42+.1*(i%3)),r2=r1+90;g.save();g.beginPath();g.rect(k*vw,48,vw,H);g.clip();g.beginPath();g.moveTo(cx+Math.cos(a)*r1,H*.45+Math.sin(a)*r1);g.lineTo(cx+Math.cos(a)*r2,H*.45+Math.sin(a)*r2);g.stroke();g.restore()}}
  if(useCam){const cw=Math.min(W*.13,190),ch=cw*(video.videoHeight/video.videoWidth||.5625);cam(W-cw-10,H-ch-10,cw,ch)}}
function readyScreen(dt){
  g.fillStyle='#9fd9ee';g.fillRect(0,0,W,H);const r=video.videoHeight/video.videoWidth||.5625,w=Math.min(W*.86,H*.68/r),h=w*r,x=W/2-w/2,y=H*.17;cam(x,y,w,h);const bs=assign();let all=true,up=true;
  players.forEach((p,i)=>{const b=bs[i],ok=b&&b.knees;all&&=!!ok;up&&=!!(ok&&b.handsUp);const cx=x+w*(n===1?.5:i?.75:.25);g.lineWidth=8;g.strokeStyle=ok?'#38b26a':'rgba(255,248,233,.9)';g.setLineDash(ok?[]:[18,14]);g.beginPath();g.roundRect(cx-w*.17,y+h*.06,w*.34,h*.88,40);g.stroke();g.setLineDash([]);rr(cx-92,y+h*.86,184,46,23,p.col);rr(cx-87,y+h*.86+5,174,36,18,'#fff8e9');text(p.name,cx,y+h*.86+24,25,'#23304f','center',160)});
  text(all?'Hands up to start!':bs.some(Boolean)||poses.length?'Step back until we can see your knees':n===2?'Stand side by side in the boxes':'Stand in the box',W/2,H*.085,Math.min(44,W*.04));
  readyHold=all&&up?readyHold+dt:Math.max(0,readyHold-dt*2);rr(W/2-150,H*.91,300,24,12,'#23304f');if(readyHold>0)rr(W/2-146,H*.91+4,Math.max(16,292*Math.min(1,readyHold)),16,8,'#ffc531');if(readyHold>=1){readyHold=0;toCount();say('Three, two, one')}}
const flakes=Array.from({length:80},()=>({x:Math.random(),y:Math.random(),r:1.5+Math.random()*3.5,s:.05+Math.random()*.09}));
let idleD=0,slow=0,frames=0;
function frame(ms){
  const now=ms/1000,raw=now-lastNow,dt=Math.min(.05,Math.max(0,raw));lastNow=now;const fresh=detect(ms);
  if(fresh&&players.length&&['count','play'].includes(mode)){const b=assign();players.forEach((p,i)=>{if(mode==='count')p.m.calibrate(b[i]);else{p.m.update(b[i],now);if(!lanes())p.m.lane=0}})}
  if(ports.length)for(let i=0;i<Math.min(3,ports.length);i++)drawPort(ports[portI++%ports.length],now);
  g.clearRect(0,0,W,H);
  if(mode==='ready')readyScreen(dt);
  else{
    if(mode==='play')step(dt,now);
    if(mode==='play'||mode==='count')moveWorld(dist,dt,now);else{idleD+=dt*.07;if(!idleOn){idleD=0;startWorld([0,3,4,2][Math.random()*4|0]);idleOn=true}moveWorld(idleD,dt,now)}
    if(mode==='play'||mode==='count')idleOn=false;
    const keep=players;if(mode==='done')players=[];view3D(now,dt);players=keep;
    if(save.xmas)for(const f of flakes){f.y+=f.s*dt*(1+f.r*.2);if(f.y>1)f.y=0;ell(((f.x+Math.sin(now*.6+f.r*9)*.012+1)%1)*W,f.y*H,f.r,f.r,'rgba(255,255,255,.85)')}
    if(mode==='play')hud(now);
    if(mode==='count'){const o=Math.ceil(countT);countT-=dt;if(Math.ceil(countT)!==o&&countT>0)tone(520,.2);ell(W/2,H*.4,H*.17,H*.17,'#fff8e9');text(Math.max(1,Math.min(3,Math.ceil(countT))),W/2,H*.41,H*.2);if(useCam){rr(W/2-260,H*.62,520,60,30,'#fff8e9');text('Hands down, stand still',W/2,H*.62+31,Math.min(36,W*.045))}if(countT<=0)toPlay()}
    if(mode==='done'&&panel==='done'&&useCam&&!heat.tour&&ms-doneAt>4000&&fresh){const b=assign();readyHold=b.every(q=>q&&q.handsUp)?readyHold+.06:0;if(readyHold>1){goAgain();toCount()}}
  }
  music();
  bits=bits.filter(b=>{b.life-=dt;b.x+=b.vx*dt;b.y+=b.vy*dt;if(!b.conf&&!b.txt)b.vy+=500*dt;if(b.txt){g.lineWidth=7;g.lineJoin='round';g.strokeStyle='#23304f';g.font=`bold ${b.r}px ui-rounded,"Arial Rounded MT Bold","Trebuchet MS",sans-serif`;g.textAlign='center';g.textBaseline='middle';g.strokeText(b.txt,b.x,b.y);text(b.txt,b.x,b.y,b.r,'#ffd84a')}else if(b.star)star(b.x,b.y,b.r*1.3,b.c);else ell(b.x,b.y,b.r,b.r,b.c);return b.life>0});
  if(mode==='play'){frames++;slow+=raw;if(frames===90){if(slow/90>.03&&quality>.6){quality-=.3;resize()}frames=slow=0}}
  requestAnimationFrame(frame)}
let idleOn=false;
/* ---------- buttons ---------- */
async function withCam(btn,err,then,fail){initAudio();$(err).textContent='';const b=$(btn),t=b.textContent;b.disabled=true;b.textContent='Getting ready';
  try{await startCamera();useCam=true;then()}
  catch(e){console.error(e);stopCamera();$(err).textContent=e.message==='nomodel'?'The body tracking file is missing from this copy of LearnLoop. Play with the keyboard for now.':e.message==='net'?'The body tracking could not start. Close other tabs and try again, or play with the keyboard.':e.name==='NotAllowedError'?'The camera is blocked. Allow it from the icon beside the address bar, then try again.':e.name==='NotReadableError'?'Another app is using the camera. Close Teams or Zoom, then try again.':'No camera was found. Plug one in, or open this page in Chrome or Edge.'}
  b.disabled=false;b.textContent=t;if(!useCam&&fail)fail()}
const heatOpt=()=>({tour:true,seed:save.tour.seed});
$('play').onclick=()=>withCam('play','err',()=>toReady(save.pick));$('keys').onclick=()=>{initAudio();useCam=false;toReady(save.pick)};
$('xmas').onclick=()=>{save.xmas=!save.xmas;store();clearWorld();idleOn=false;home()};$('music').onclick=()=>{save.music=!save.music;store();home()};
$('tourBtn').onclick=()=>{initAudio();save.tour?nextUp():tourSetup()};$('tBack').onclick=home;$('tStart').onclick=()=>tourStart(false);$('tKeys').onclick=()=>tourStart(true);
$('nxGo').onclick=()=>{const h=save.tour.heats[save.tour.i];if(save.tour.keys){useCam=false;initAudio();toReady(h,heatOpt())}else withCam('nxGo','nxErr',()=>toReady(h,heatOpt()))};
$('nxHome').onclick=home;$('dGo').onclick=goAgain;$('dHome').onclick=home;$('aHome').onclick=()=>{save.tour=null;store();home()};
function stopRace(){dropChars();home()}
$('exit').onclick=stopRace;
addEventListener('keydown',e=>{if(e.key==='Escape'&&['ready','count','play'].includes(mode))return stopRace();if(mode!=='play'||useCam||e.repeat)return;
  const t=performance.now()/1000,k=e.key.toLowerCase(),A=['arrowleft','arrowright','arrowup','arrowdown'],Z=['a','d','w','s'],P=A.includes(k)?0:Z.includes(k)?1:-1;if(P<0||!players[P])return;e.preventDefault();const q=(P?Z:A).indexOf(k),m=players[P].m;
  if(q<2){if(lanes())m.lane=Math.max(-1,Math.min(1,m.lane+(q?1:-1)))}else if(q===2)m.doJump(t);else{m.lastDuck=t;m.ducks++}});
addEventListener('resize',()=>resize());
/* ---------- LearnLoop: parent switch and move breaks ---------- */
// A move break follows learning when a parent has turned it on. It ends when the child has moved for the goal time,
// at the time limit, or after a short stretch if the camera cannot be used. Keyboard play never counts as moving.
let mv=null,mvMoving=0,mvSent=0,mvEndsAt=0,mvPid=null,mvBusy=false;
const ll=m=>{try{return chrome.runtime.sendMessage(m).catch(()=>null)}catch(e){return Promise.resolve(null)}};
const mins=s=>{const k=Math.max(1,Math.ceil(s/60));return plural(k,'minute')};
function moveSend(){const d=mvMoving-mvSent;if(d<1)return Promise.resolve(null);mvSent=mvMoving;return ll({type:'moveProgress',sec:Math.round(d)}).then(r=>{if(r&&r.info)mv.info=r.info;if(r&&r.done)mv.done=true;if(r&&r.saved)mv.saved=r.saved;return r})}
const mvLeft=()=>mvEndsAt-performance.now()/1000;
function moveHome(){show('move');const I=mv.info,need=Math.max(0,I.goalSec-I.movingSec);$('mvTitle').textContent=I.movingSec?`Keep going, ${mv.child.name}!`:`Time to move, ${mv.child.name}!`;
  $('mvBar').style.width=Math.min(100,I.movingSec/I.goalSec*100)+'%';$('mvInfo').textContent=`Move for ${mins(need)} to finish your move break.`;$('mvErr').textContent='';
  if(mvLeft()<=0)return moveEnd('time_limit')}
async function moveAfterRace(){await moveSend();if(mv.done)return moveDone('goal');if(mvLeft()<=0)return moveEnd('time_limit');
  const need=Math.max(0,mv.info.goalSec-mv.info.movingSec);$('dMsg').textContent=`${mins(need)} more moving to finish your move break.`;$('dAgain').textContent='Hands up to play again';$('dGo').textContent='Play again';
  say(`Well done! ${mins(need)} more moving, then back to your video.`)}
async function moveEnd(reason){if(mvBusy)return;mvBusy=true;await moveSend();const r=await ll({type:'moveFinish',reason});if(r&&r.saved)mv.saved=r.saved;moveDone(reason)}
function moveDone(reason){mode='menu';dropChars();players=[];stopCamera();useCam=false;show('mvDone');
  $('mvdTitle').textContent=reason==='goal'?`Brilliant moving, ${mv.child.name}!`:`Well done, ${mv.child.name}!`;
  $('mvdMsg').textContent=reason==='goal'?`You moved for ${mins(mv.info.goalSec)}. Your video is ready.`:'Move break finished. Your video is ready.';
  if(reason==='goal'){confetti();fanfare()}say($('mvdTitle').textContent+' Your video is ready.')}
function moveBack(){const s=mv&&mv.saved;if(s&&s.url){const u=new URL(s.url);if(s.pos)u.searchParams.set('t',s.pos+'s');location.href=u.toString()}else location.href='https://www.youtube.com/'}
function moveStretch(){show('stretch');const moves=['Jump on the spot!','Touch your toes!','Stretch up high!','Wiggle your arms!','Run on the spot!','Big star jumps!'];let t=60,i=0;
  const tick=()=>{if(t%10===0){$('stDo').textContent=moves[i%moves.length];say(moves[i++%moves.length])}$('stLeft').textContent=plural(t,'second')+' to go';if(--t<0)return moveEnd('no_camera');setTimeout(tick,1000)};tick()}
function movePlayer(){const c=mv.child;let p=save.players.find(q=>q.lp===c.id)||save.players.find(q=>!q.lp&&q.name.toLowerCase()===c.name.toLowerCase());
  if(!p){p=newP(c.little?'g1':'b1',c.little?'little':'big',COLOURS[save.players.length%8][1]);p.name=c.name.slice(0,12);save.players.push(p)}p.lp=c.id;store();return p.id}
$('mvGo').onclick=()=>withCam('mvGo','mvErr',()=>toReady([mvPid]),()=>setTimeout(moveStretch,2500));
$('mvBack').onclick=moveBack;
ll({type:'status'}).then(st=>{if(st&&st.games&&st.games.starRunners!==true){show('off');return}
  return ll({type:'moveStart'}).then(r=>{if(!r||!r.active)return;mv=r;mvEndsAt=performance.now()/1000+Math.max(0,r.info.maxSec-r.info.elapsedSec);mvPid=movePlayer();home();say(`Time to move, ${r.child.name}! Step back so the camera can see you.`)})});
setInterval(()=>{if(mv&&!mvBusy&&mvLeft()<=0&&!['ready','count','play'].includes(mode)&&panel!=='stretch')moveEnd('time_limit')},2000);
try{init3D($('w'));shadow=new T3.Mesh(SHG,SHM);shadow.frustumCulled=false;aura=new T3.Mesh(new T3.SphereGeometry(1.35,20,14),new T3.MeshBasicMaterial({color:'#7df3ff',transparent:true,opacity:.3,depthWrite:false}));scene.add(shadow,aura);resize();home();requestAnimationFrame(frame)}
catch(e){console.error(e);$('err').textContent='This browser cannot show 3D. Open the page in an up to date Chrome or Edge.'}


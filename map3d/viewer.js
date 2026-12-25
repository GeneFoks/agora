// AGORA TEXAS 3D map: real relief, ground, plants and buildings. Plain WebGL2, no libraries.
// Same interface as the three.js viewer it replaced (kept as viewer-classic.js for browsers without WebGL2).
// Photographs and heights are in map3d/land/ (USGS 3DEP lidar, USGS NAIP aerial image, own footage).
import { FX, LOT2D, toScene, fromScene, insideLot, zoneMid, defaultFence, sunAt, GRID_TO_TRUE } from '/map3d/geo.js';
export { toScene, fromScene };
const ASSETS=new URL('./land/',import.meta.url).href;
const calm=matchMedia('(prefers-reduced-motion:reduce)').matches;
const num=v=>v==null||v===''?null:Number(v);
// ground plants cut from the 4K footage: position in the sheet and width/height
const CELLS=[[0.0,0.0,0.25,0.3076923076923077,1.333],[0.25,0.0,0.5,0.327724358974359,1.252],[0.5,0.0,0.75,0.3141025641025641,1.306],[0.75,0.0,1.0,0.2171474358974359,1.889],[0.0,0.33253205128205127,0.25,0.5769230769230769,1.679],[0.25,0.33253205128205127,0.5,0.5208333333333334,2.179],[0.5,0.33253205128205127,0.75,0.625,1.403],[0.75,0.33253205128205127,1.0,0.5825320512820513,1.641],[0.0,0.6298076923076923,0.25,0.8189102564102564,2.169],[0.25,0.6298076923076923,0.5,0.8157051282051282,2.207],[0.5,0.6298076923076923,0.75,1.0,1.108],[0.75,0.6298076923076923,1.0,0.9951923076923077,1.123]];
const hex=h=>[1,3,5].map(i=>(parseInt(h.slice(i,i+2),16)/255)**2.2);
const norm=v=>{const l=Math.hypot(...v)||1;return v.map(x=>x/l)}, cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]], dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2], sub=(a,b)=>[a[0]-b[0],a[1]-b[1],a[2]-b[2]];
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), sst=(a,b,x)=>{x=clamp((x-a)/(b-a),0,1);return x*x*(3-2*x)};
// Sun: south-west, low, as in the footage
const SA=232*Math.PI/180,SE=26*Math.PI/180,SUN0=[Math.sin(SA)*Math.cos(SE),Math.sin(SE),-Math.cos(SA)*Math.cos(SE)];


const COMMON=`#version 300 es
precision highp float;precision highp int;precision highp sampler2D;precision highp sampler2DArray;precision highp sampler2DShadow;
uniform mat4 uVP,uSM;uniform vec3 uEye,uSun,uD;uniform vec2 uSize;uniform vec4 uLot;uniform float uEx,uT,uK;uniform sampler2DShadow tS;uniform sampler2D tH,tM;
uniform vec3 HZ,SUNC,AMB;uniform vec4 uMood,uLamp[10];uniform int uLn;uniform sampler2D tV;
vec2 vis(int i){return texelFetch(tV,ivec2(i,0),0).rg;}
// light that does not dim at night, and warm pools of light near buildings
vec3 glow(vec3 c){return c/uMood.rgb;}
vec3 lamp(vec2 p){vec3 l=vec3(0);if(uMood.w>0.)for(int i=0;i<uLn;i++){vec2 d=p-uLamp[i].xy;l+=vec3(1.5,.86,.36)*uLamp[i].w*exp(-dot(d,d)/(uLamp[i].z*uLamp[i].z));}return glow(l)*uMood.w;}
vec3 fog(vec3 c,vec3 p){float d=length(p-uEye);return mix(c,HZ,1.-exp(-pow(d/9000.,1.2)));}
vec3 tone(vec3 c){c=c*uMood.rgb*1.12;c=c/(1.+c*.28);return pow(clamp(c,0.,1.),vec3(1./2.2));}
float h21(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+1.),f.x),f.y);}
float hh(vec2 q){vec2 g=clamp(q/uSize,0.,1.)*vec2(textureSize(tH,0)-1);ivec2 i=min(ivec2(g),textureSize(tH,0)-2);vec2 f=g-vec2(i);vec2 r=mix(mix(texelFetch(tH,i,0).rg,texelFetch(tH,i+ivec2(1,0),0).rg,f.x),mix(texelFetch(tH,i+ivec2(0,1),0).rg,texelFetch(tH,i+1,0).rg,f.x),f.y);return mix(r.x,r.y,uK)*uEx;}
// share of tall rust-coloured grass: patches, thicker where the footage shows it (zones 4-5 and the far end)
float tall(vec2 p){float d=dot(vec3(p,1),uD);float b=.17*smoothstep(190.,205.,d)*(1.-smoothstep(285.,310.,d))+.22*smoothstep(545.,600.,d)-.03;return smoothstep(.55,.66,vn(p/24.)*.6+vn(p/8.+5.)*.4+b);}
// what the plan puts on the ground: r gravel, g lawn, b soil
vec3 pmask(vec2 p){vec2 u=(p-uLot.xy)/uLot.zw;return any(lessThan(u,vec2(0)))||any(greaterThan(u,vec2(1)))?vec3(0):textureLod(tM,u,0.).rgb;}
float shade(vec3 p){vec4 q=uSM*vec4(p,1);vec3 u=q.xyz*.5+.5;float e=max(abs(q.x),abs(q.y));if(e>.98||u.z>1.)return 1.;float s=0.;vec2 t=vec2(.75)/2048.;for(int i=0;i<4;i++)s+=texture(tS,vec3(u.xy+t*vec2(i<2?-1.:1.,(i&1)==0?-1.:1.),u.z-.0012));return mix(s*.25,1.,smoothstep(.85,.98,e));}
`;

export async function createScene(container,data,opts={}){
  const cv=document.createElement('canvas');cv.setAttribute('aria-label','3D');const gl=cv.getContext('webgl2',{antialias:true,powerPreference:'high-performance'});
  if(!gl)throw Error('WebGL2 is not available');
  container.appendChild(cv);const bar=document.createElement('div');bar.className='m3-loading m3-bar';bar.innerHTML='<progress max="8" value="0"></progress>';container.appendChild(bar);const pr=()=>{bar.firstChild.value++};
 function prog(v,f){const p=gl.createProgram();for(const[t,s]of[[gl.VERTEX_SHADER,v],[gl.FRAGMENT_SHADER,f]]){const o=gl.createShader(t);gl.shaderSource(o,COMMON+s);gl.compileShader(o);if(!gl.getShaderParameter(o,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(o));gl.attachShader(p,o)}
   gl.linkProgram(p);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));
   const u={},n=gl.getProgramParameter(p,gl.ACTIVE_UNIFORMS);for(let i=0;i<n;i++){const a=gl.getActiveUniform(p,i).name;u[a.replace('[0]','')]=gl.getUniformLocation(p,a)}return{p,u}}
 function tex(im,unit,{repeat=false,pre=false}={}){const t=gl.createTexture();gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,pre);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im);gl.generateMipmap(gl.TEXTURE_2D);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,false);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);const w=repeat?gl.REPEAT:gl.CLAMP_TO_EDGE;gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,w);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,w);
   const an=gl.getExtension('EXT_texture_filter_anisotropic');if(an)gl.texParameterf(gl.TEXTURE_2D,an.TEXTURE_MAX_ANISOTROPY_EXT,8)}
 function vao(attrs,index){const v=gl.createVertexArray();gl.bindVertexArray(v);for(const[loc,size,data,div,type,nrm]of attrs){const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,data,div?gl.DYNAMIC_DRAW:gl.STATIC_DRAW);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,type||gl.FLOAT,!!nrm,0,0);if(div)gl.vertexAttribDivisor(loc,1);v['b'+loc]=b}
   if(index){gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,index,gl.STATIC_DRAW)}gl.bindVertexArray(null);return v}
 
 
  const js=u=>fetch(ASSETS+u).then(r=>{if(!r.ok)throw Error(u);return r.json()}).then(d=>{pr();return d}),img=u=>new Promise((ok,no)=>{const i=new Image;i.crossOrigin='anonymous';i.onload=()=>{pr();ok(i)};i.onerror=()=>no(Error(u));i.src=ASSETS+u});
  let D,ground,tiles,plants,leaves,foliage,tufts,trees;
  try{[D,ground,tiles,plants,leaves,foliage,tufts,trees]=await Promise.all([js('data.json'),img('ground.jpg'),img('tiles.jpg'),img('plants.webp'),img('leaves.webp'),img('foliage.webp'),img('tufts.webp'),img('trees.webp')])}catch(e){container.innerHTML='';throw e}
  const SUN=[...SUN0];
  // Scene axes (X = -d, Z = -north, survey grid) expressed in the terrain tile (x east, z south, metres)
  const T0=Math.atan2(-D.d[1],-D.d[0]),E=[Math.cos(T0),Math.sin(T0)],N0=[Math.sin(T0),-Math.cos(T0)];
  const O=(()=>{let a=0,b=0;D.poly.forEach((p,i)=>{const[X,Z]=LOT2D[i];a+=p[0]-(E[0]*X-N0[0]*Z);b+=p[1]-(E[1]*X-N0[1]*Z)});return[a/D.poly.length,b/D.poly.length]})();
  const place=o=>{const[X,Z]=toScene(Number(o.d),Number(o.y));return[O[0]+E[0]*X-N0[0]*Z,O[1]+E[1]*X-N0[1]*Z]};
  // The plan comes from the site data: one number per object, used by filters, picking and selection
  const NID=data.objects.length+1,FENCE=data.objects.length,byRaw=Object.fromEntries(data.objects.map(o=>[o.id,o]));
  const conv=(o,i)=>({i,id:o.id,c:o.category,s:o.shape,p:place(o),w:num(o.w),l:num(o.l),h:num(o.h),r:num(o.r),a:num(o.rotation_deg)||0,plant:o.category==='plant',species:o.species});
  const ALL=data.objects.map(conv),SPC=Object.fromEntries((data.species||[]).map(q=>[q.code,q]));
  const P={turn:T0,obj:ALL.filter(o=>!o.plant),plants:ALL.filter(o=>o.plant).map(o=>{const q=SPC[o.species]||{};return[o.species,...o.p,o.r||(num(q.crown)||4)/2,o.h||num(q.height)||4,o.i]}),sp:Object.fromEntries(Object.values(SPC).map(q=>[q.code,[q.name_ru,q.kind,q.color]])),paths:data.paths.map(p=>({id:p.id,t:p.type,w:num(p.width)||2,p:(p.points||[]).map(([d,y])=>place({d,y})),closed:p.closed}))};
  const FALL=['','tree','#6c9a3e'],posOf=ALL.map(o=>o.p);let cid=0,BW=0;const ID=()=>cid*32;
  const {W,H,nx,nz}=D, sx=W/(nx-1), sz=H/(nz-1);
  // Heights: 2 cm steps stored as row deltas, metres above 128 m
  const raw=atob(D.h), Hm=new Float32Array(nx*nz);let first=D.q0;
  for(let j=0;j<nz;j++){let q=0;for(let i=0;i<nx;i++){const d=raw.charCodeAt(j*nx+i)<<24>>24;if(i===0){first+=d;q=first}else q+=d;Hm[j*nx+i]=q*.02}}
  const at=(A,x,z)=>{const u=clamp(x/sx,0,nx-1.001),v=clamp(z/sz,0,nz-1.001),i=u|0,j=v|0,f=u-i,g=v-j,k=j*nx+i;return (A[k]*(1-f)+A[k+1]*f)*(1-g)+(A[k+nx]*(1-f)+A[k+nx+1]*f)*g};
  const H0=(x,z)=>at(Hm,x,z);

  // ---------- the plan: earthworks (levelled pads and ring courtyards) ----------
  const frame=(o,a=0)=>{const z=(a*Math.PI/180)+T0;return{o,E:[Math.cos(z),Math.sin(z)],N:[Math.sin(z),-Math.cos(z)]}};
  const loc=(F,x,z)=>{const a=x-F.o[0],b=z-F.o[1];return[a*F.E[0]+b*F.E[1],a*F.N[0]+b*F.N[1]]}, wld=(F,e,n)=>[F.o[0]+F.E[0]*e+F.N[0]*n,F.o[1]+F.E[1]*e+F.N[1]*n];
  const area=(c,r,fn)=>{for(let j=Math.max(0,Math.floor((c[1]-r)/sz));j<=Math.min(nz-1,(c[1]+r)/sz);j++)for(let i=Math.max(0,Math.floor((c[0]-r)/sx));i<=Math.min(nx-1,(c[0]+r)/sx);i++)fn(j*nx+i,i*sx,j*sz)};
  const byId=Object.fromEntries(ALL.map(o=>[o.id,o]));
  function earth(on){const A=Hm.slice();for(const o of P.obj){if(!on(o.id))continue;
      const q={hangar:[4,4,7],pavilion:[2.8,2.9,5],greenhouse:[3,3,5],amphitheater:[2,2,5],tech:[2,2,3]}[o.id];
      if(q){const w=(o.w||o.r*2)+q[0],l=(o.l||o.r*2)+q[1],soft=q[2],F=frame(o.p,o.a),y=at(A,...o.p);area(o.p,Math.hypot(w,l)/2+soft+2,(k,x,z)=>{const[e,n]=loc(F,x,z),d=Math.hypot(Math.max(0,Math.abs(e)-w/2),Math.max(0,Math.abs(n)-l/2));A[k]+=(y-A[k])*(1-sst(.5,soft,d))})}
      const rr={bath_ring:23.6,homes_ring:27.2}[o.id];if(rr){const y=at(A,...o.p);area(o.p,rr+9,(k,x,z)=>{A[k]+=(y-A[k])*(1-sst(rr,rr+8,Math.hypot(x-o.p[0],z-o.p[1])))})}}
    return A}
  const Hp=earth(id=>byId[id]);let Hf=Hm.slice(),Ht=Hp,kP=1;const H1=(x,z)=>at(Hp,x,z),hAt=(x,z)=>kP===1?at(Ht,x,z):at(Hf,x,z)*(1-kP)+at(Ht,x,z)*kP;
  const baseF=new Float32Array(NID),baseT=new Float32Array(NID);
  function setNormals(A,out){for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const k=j*nx+i,a=(A[k-(i>0?1:0)]-A[k+(i<nx-1?1:0)])/(2*sx),c=(A[k-(j>0?nx:0)]-A[k+(j<nz-1?nx:0)])/(2*sz),q=127/Math.sqrt(a*a+c*c+1);out[k*4]=a*q;out[k*4+1]=q;out[k*4+2]=c*q}}
  let gsig='';
  function setGround(on){const g=P.obj.filter(o=>/^(hangar|pavilion|greenhouse|amphitheater|tech|bath_ring|homes_ring)$/.test(o.id)&&on(o.id)).map(o=>o.id).join();if(g===gsig&&posT)return;gsig=g;Hf=Ht;Ht=earth(on);posT=1;
    for(let k=0;k<nx*nz;k++){pos[k*4+1]=Hf[k];pos[k*4+3]=Ht[k];hz[k*2]=Hf[k];hz[k*2+1]=Ht[k]}nr[0].set(nr[1]);setNormals(Ht,nr[1]);
    [[vT.b0,pos],[vT.b1,nr[0]],[vT.b2,nr[1]]].forEach(([b,a])=>{gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,a,gl.DYNAMIC_DRAW)});
    gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,tHz);gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,nx,nz,0,gl.RG,gl.FLOAT,hz);
    posOf.forEach((p,i)=>{baseF[i]=at(Hf,...p);baseT[i]=at(Ht,...p)})}
  let posT=0;

  // Terrain mesh and a skirt to the horizon
  const ring=[];for(let i=0;i<nx;i++)ring.push([i,0]);for(let j=1;j<nz;j++)ring.push([nx-1,j]);for(let i=nx-2;i>=0;i--)ring.push([i,nz-1]);for(let j=nz-2;j>0;j--)ring.push([0,j]);
  const N=nx*nz,R=ring.length,pos=new Float32Array((N+R*2)*4),nr=[new Int8Array((N+R*2)*4),new Int8Array((N+R*2)*4)],idx=[];
  for(let j=0;j<nz;j++)for(let i=0;i<nx;i++){const k=j*nx+i;pos.set([i*sx,Hm[k],j*sz,Hp[k]],k*4);
    if(i<nx-1&&j<nz-1)idx.push(k,k+nx,k+1,k+1,k+nx,k+nx+1)}
  ring.forEach(([i,j],r)=>{const x=i*sx,z=j*sz,dx=x-W/2,dz=z-H/2,l=Math.hypot(dx,dz);[[260,.75],[9000,1]].forEach(([o,m],q)=>{const e=N+r+q*R,y=Hm[j*nx+i]*(1-m)+4.6*m;pos.set([x+dx/l*o,y,z+dz/l*o,y],e*4);nr[0].set([0,127,0,0],e*4);nr[1].set([0,127,0,0],e*4)});
    const s=(r+1)%R,a=j*nx+i,b=ring[s][1]*nx+ring[s][0];idx.push(a,b,N+r,b,N+s,N+r,N+r,N+s,N+R+r,N+s,N+R+s,N+R+r)});
  setNormals(Hp,nr[1]);nr[0].set(nr[1]);
  const index=new Uint32Array(idx),vT=vao([[0,4,pos],[1,4,nr[0],0,gl.BYTE,true],[2,4,nr[1],0,gl.BYTE,true]],index);
  tex(ground,0);tex(plants,2);tex(trees,3,{pre:true});tex(leaves,5);
  // four ground photographs in one array
  gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D_ARRAY,gl.createTexture());{const c=document.createElement('canvas'),s=c.width=c.height=768,g=c.getContext('2d',{willReadFrequently:true});gl.texStorage3D(gl.TEXTURE_2D_ARRAY,10,gl.RGBA8,s,s,4);for(let i=0;i<4;i++){g.drawImage(tiles,0,-i*s);gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,i,s,s,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(g.getImageData(0,0,s,s).data.buffer))}}
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);{const an=gl.getExtension('EXT_texture_filter_anisotropic');if(an)gl.texParameterf(gl.TEXTURE_2D_ARRAY,an.TEXTURE_MAX_ANISOTROPY_EXT,8)}
  gl.activeTexture(gl.TEXTURE8);gl.bindTexture(gl.TEXTURE_2D_ARRAY,gl.createTexture());{const c=document.createElement('canvas'),g=c.getContext('2d',{willReadFrequently:true});c.width=c.height=512;gl.texStorage3D(gl.TEXTURE_2D_ARRAY,10,gl.RGBA8,512,512,2);for(let i=0;i<2;i++){g.clearRect(0,0,512,512);g.drawImage(foliage,0,-i*512);gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,i,512,512,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(g.getImageData(0,0,512,512).data.buffer))}}gl.generateMipmap(gl.TEXTURE_2D_ARRAY);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.activeTexture(gl.TEXTURE9);gl.bindTexture(gl.TEXTURE_2D_ARRAY,gl.createTexture());{const c=document.createElement('canvas'),g=c.getContext('2d',{willReadFrequently:true});c.width=c.height=512;gl.texStorage3D(gl.TEXTURE_2D_ARRAY,10,gl.RGBA8,512,512,4);for(let i=0;i<4;i++){g.clearRect(0,0,512,512);g.drawImage(tufts,0,-i*512);gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,i,512,512,1,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(g.getImageData(0,0,512,512).data.buffer))}}gl.generateMipmap(gl.TEXTURE_2D_ARRAY);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  const hz=new Float32Array(nx*nz*2);for(let i=0;i<nx*nz;i++){hz[i*2]=Hm[i];hz[i*2+1]=Hp[i]}
  const tHz=gl.createTexture(),tVis=gl.createTexture();gl.activeTexture(gl.TEXTURE10);gl.bindTexture(gl.TEXTURE_2D,tVis);for(const p of[gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);gl.activeTexture(gl.TEXTURE4);gl.bindTexture(gl.TEXTURE_2D,tHz);gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,nx,nz,0,gl.RG,gl.FLOAT,hz);for(const p of[gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.NEAREST);

  // Paths, parking, lawns and beds painted into a mask of the lot (17 cm per pixel)
  const LOT=[162,174,714,178.5], mc=document.createElement('canvas');mc.width=4096;mc.height=1024;const g2=mc.getContext('2d');let maskReady=0;
  function paint(on,paths){const g=g2;g.setTransform(1,0,0,1,0,0);g.globalCompositeOperation='source-over';g.fillStyle='#000';g.fillRect(0,0,4096,1024);g.scale(4096/LOT[2],1024/LOT[3]);g.translate(-LOT[0],-LOT[1]);g.globalCompositeOperation='lighter';g.lineJoin='round';
    const rect=(o,w,l,c,e=0,n=0)=>{const F=frame(o.p,o.a);g.fillStyle=c;g.beginPath();[[-1,-1],[1,-1],[1,1],[-1,1]].forEach(([a,b],i)=>{const q=wld(F,e+a*w/2,n+b*l/2);i?g.lineTo(...q):g.moveTo(...q)});g.fill()},disc=(p,r,c)=>{g.fillStyle=c;g.beginPath();g.arc(p[0],p[1],r,0,7);g.fill()},hole=(p,r)=>{g.globalCompositeOperation='source-over';disc(p,r,'#000');g.globalCompositeOperation='lighter'};
    if(on('bath_ring')){const o=byId.bath_ring;disc(o.p,22.9,'#0b0');hole(o.p,8.6);disc(o.p,8.6,'#e00')}if(on('star_meadow'))disc(byId.star_meadow.p,7.5,'#0f0');
    if(on('homes_ring')){const o=byId.homes_ring,F=frame(o.p),q=(e,n)=>wld(F,e,n);disc(o.p,27,'#0b0');g.strokeStyle='#c00';g.lineWidth=1.9;g.beginPath();for(let i=0;i<=72;i++){const a=i/36*Math.PI,r=11.2+1.3*Math.sin(a*5+.7),v=q(Math.sin(a)*r,Math.cos(a)*r);i?g.lineTo(...v):g.moveTo(...v)}for(const[a,b]of[[[-9,-5],[6,-6]],[[6.2,-6],[2,3]],[[2,3],[-6,8]],[[6.2,-6],[11,3]]]){g.moveTo(...q(...a));g.quadraticCurveTo(...q((a[0]+b[0])/2+2,(a[1]+b[1])/2+2.4),...q(...b))}g.stroke();disc(q(6.2,-6),3.1,'#b00')}
    for(const o of P.obj){if(!on(o.id))continue;if(/^parking|^rv_|^nursery|^culvert/.test(o.id))rect(o,o.w,o.l,'#f00');if(/^farm_b/.test(o.id))rect(o,o.w,o.l,'#00f');const m={hangar:[5,5,'#f00'],greenhouse:[3,3,'#f00'],pavilion:[3.8,3.9,'#e00'],tech:[2,2,'#d00']}[o.id];if(m)rect(o,o.w+m[0],o.l+m[1],m[2]);if(o.s==='amphitheater'){const F=frame(o.p,o.a);disc(wld(F,0,FO.c),8.3,'#f00');disc(wld(F,0,6.5),5,'#f00');disc(wld(F,0,FO.c-9.6),1.45,'#f00');disc(wld(F,0,FO.c-11.6),1.7,'#e00')}if(o.id==='hammock_court'){rect(o,16,16,'#0b0');rect(o,10,10,'#d00')}}
    const ids=new Set(paths.map(p=>p.id));for(const p of P.paths){if(!ids.has(p.id)||p.t==='creek'||p.p.length<2)continue;g.strokeStyle=p.t==='road'?'#f00':p.t==='utility'?'#00f':'#e00';g.lineWidth=p.w;g.setLineDash(p.t==='trail'?[6,4]:[]);g.beginPath();p.p.forEach((q,i)=>i?g.lineTo(...q):g.moveTo(...q));if(p.closed)g.closePath();g.stroke();g.setLineDash([])}
    if(maskReady){gl.activeTexture(gl.TEXTURE6);gl.bindTexture(gl.TEXTURE_2D,tMask);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,mc);gl.generateMipmap(gl.TEXTURE_2D)}}
  tex(mc,6);gl.activeTexture(gl.TEXTURE6);const tMask=gl.getParameter(gl.TEXTURE_BINDING_2D);maskReady=1;

  
  const pT=prog(`layout(location=0)in vec4 a;layout(location=1)in vec4 n;layout(location=2)in vec4 m;out vec3 p,vn_;void main(){p=vec3(a.x,mix(a.y,a.w,uK)*uEx,a.z);vec3 q=mix(n.xyz,m.xyz,uK);vn_=vec3(q.x*uEx,q.y,q.z*uEx);gl_Position=uVP*vec4(p,1);}`,
  `in vec3 p,vn_;out vec4 o;uniform sampler2D tG;uniform sampler2DArray tA;uniform vec2 uP[8];uniform vec4 uZ[12],uSel,uCell,uBlk;uniform int uZn;uniform float uZone;
  vec3 tl(vec2 q,float l){vec2 g=fwidth(q);float k=smoothstep(.35,.65,vn(q*.37+l*9.));vec3 a=texture(tA,vec3(q,l)).rgb,b=texture(tA,vec3(mat2(.6,.8,-.8,.6)*q+.37,l)).rgb;return pow(mix(a,b,k),vec3(2.2));}
  void main(){vec2 uv=p.xz/uSize;vec2 e=min(p.xz,uSize-p.xz);float ins=smoothstep(0.,70.,min(e.x,e.y));
    vec3 c=pow(texture(tG,uv).rgb,vec3(2.2));float n1=vn(p.xz/90.),n2=vn(p.xz/21.);
    vec3 far=mix(vec3(.125,.115,.05),vec3(.2,.15,.075),n1*.7+n2*.3);far*=.8+.4*vn(p.xz/vec2(310.,170.)+3.);c=mix(far,c,ins);
    float dist=length(p-uEye),road=smoothstep(.26,.42,c.b)*ins,t=tall(p.xz)*ins,tf=mix(t,smoothstep(.25,.8,vn(p.xz/24.)*.5+vn(p.xz/5.)*.5)*.55+t*.25,smoothstep(60.,320.,dist));
    vec3 mac=c*mix(1.5,1.6,tf)*mix(vec3(1.04,1.,.80),vec3(1.2,.95,.66),tf)*(.82+.36*vn(p.xz/3.1)*(1.-smoothstep(150.,600.,dist))+.12*vn(p.xz/47.));
    vec2 q=p.xz/vec2(2.7,2.1);float st=smoothstep(.45,.62,vn(p.xz/9.+17.));
    vec3 near=mix(mix(tl(q,2.),tl(q,1.),st),tl(q,3.)*vec3(1.1,.92,.78),t);near=mix(near,tl(q,0.),smoothstep(.62,.72,vn(p.xz/6.+41.))*(1.-t)*.8);
    float lum=dot(mac,vec3(.3,.6,.1));near*=clamp(lum/.17,.75,1.35)*1.05;
    c=mix(near,mac*(.55+.45*dot(near,vec3(.3,.6,.1))/.115),smoothstep(6.,75.,dist)*.92+.04);
    vec2 g2=mat2(.8,.6,-.6,.8)*p.xz;float gr=texture(tA,vec3(g2*1.1,0.)).g*.8+texture(tA,vec3(g2.yx*2.7,1.)).g*.7,gl2=texture(tA,vec3(g2*1.6,2.)).g*.8+texture(tA,vec3(g2.yx*3.1,3.)).g*.7;
    vec3 grav=vec3(.40,.35,.285)*(.62+.40*mix(.5,gr,1.-smoothstep(8.,40.,dist))+.42*vn(p.xz*7.)*(1.-smoothstep(20.,90.,dist))+.25*vn(p.xz/3.));
    c=mix(c,grav*vec3(1.05,1.,.92),road);
    // the plan
    vec3 m=pmask(p.xz+(vec2(vn(p.xz*3.1),vn(p.xz*3.1+9.))-.5)*.3);
    vec3 lawn=mix(vec3(.105,.17,.045),vec3(.17,.23,.07),vn(p.xz/2.3)*.6+.4*vn(p.xz*2.7))*(.62+.60*mix(.5,gl2,1.-smoothstep(8.,40.,dist))+.25*vn(p.xz*11.));
    float rw=abs(fract(dot(p.xz,vec2(-uD.y,uD.x))/1.3)-.5)*2.;vec3 soil=mix(vec3(.085,.058,.038),vec3(.16,.115,.075),vn(p.xz*5.))*(.6+.6*rw);
    c=mix(c,lawn,smoothstep(.2,.6,m.g));c=mix(c,soil,smoothstep(.3,.6,m.b));c=mix(c,grav,smoothstep(.25,.6,m.r));
    vec3 alb=c;vec3 n=normalize(vn_);float ndl=dot(n,uSun),df=clamp(ndl/uSun.y,0.,1.9);float s=shade(p);
    c*=mix(vec3(.27,.33,.43),vec3(1.),s*clamp(df,0.,1.))*(1.+.5*(df-1.)*s);c*=1.04;if(uMood.w>0.)c+=alb*lamp(p.xz)*1.3;
    vec2 qz=p.xz;bool in_=false;float bd=1e9;vec2 bv=vec2(1,0);for(int i=0,j=7;i<8;j=i++){vec2 A=uP[i],B=uP[j];if(((A.y>qz.y)!=(B.y>qz.y))&&(qz.x<(B.x-A.x)*(qz.y-A.y)/(B.y-A.y)+A.x))in_=!in_;vec2 g=B-A,h=qz-A;vec2 w2=h-g*clamp(dot(h,g)/dot(g,g),0.,1.);float l2=length(w2);if(l2<bd){bd=l2;bv=vec2(-g.y,g.x)/length(g);}}
    float px=fwidth(p.x)+fwidth(p.z);
    if(in_&&uZone>0.){float d=dot(vec3(qz,1),uD);for(int i=0;i<uZn;i++){if(d>=uZ[i].w&&(i==uZn-1||d<uZ[i+1].w)){c=mix(c,uZ[i].rgb*(.35+.65*s),.42*uZone);}
      if(i>0){float l=abs(d-uZ[i].w);c=mix(c,vec3(1),(1.-smoothstep(.15,.15+px,l))*.7*uZone);}}}
    float bp=abs(dot(dFdx(qz),bv))+abs(dot(dFdy(qz),bv)),lw=max(.12,bp*.9);c=mix(c,vec3(1.,.62,.16)*1.2,(1.-smoothstep(lw,lw+bp,bd))*mix(.18,.95,smoothstep(4.,40.,uEye.y-p.y)));
 // selection ring, 1 m cell and its 10 m block, drawn on the ground itself
    if(uSel.w>0.){float d=abs(length(p.xz-uSel.xy)-uSel.z),w=max(.16,px*1.6);c=mix(c,glow(vec3(1.,.36,.06)*1.3),1.-smoothstep(w,w+px,d));}
    if(uCell.w>0.){vec2 a=vec2(dot(p.xz-uCell.xy,uD.xy),dot(p.xz-uCell.xy,vec2(-uD.y,uD.x))),b=vec2(dot(p.xz-uBlk.xy,uD.xy),dot(p.xz-uBlk.xy,vec2(-uD.y,uD.x)));float m1=max(abs(a.x),abs(a.y)),m2=abs(max(abs(b.x),abs(b.y))-5.);c=mix(c,glow(vec3(1.,.36,.06)*1.3),max((1.-smoothstep(.5,.5+px,m1))*.75,(1.-smoothstep(max(.05,px),max(.05,px)*2.,m2))*.9));}
    o=vec4(tone(fog(c,p)),1);}`);
  const pTp=prog(`layout(location=0)in vec4 a;void main(){gl_Position=uVP*vec4(a.x,mix(a.y,a.w,uK)*uEx,a.z,1);}`,`out vec4 o;void main(){o=vec4(0);}`);

  const pS=prog(`out vec2 q;void main(){q=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;gl_Position=vec4(q,1,1);}`,
  `in vec2 q;out vec4 o;uniform vec3 uR,uU,uF;
  void main(){vec3 d=normalize(uF+uR*q.x+uU*q.y);float y=max(d.y,0.);
    vec3 c=mix(HZ,vec3(.10,.31,.66),smoothstep(0.,.32,y));c=mix(c,vec3(.03,.115,.36),smoothstep(.2,.95,y));
    vec2 s=d.xz/(y+.13);s=mat2(.91,-.42,.42,.91)*s;float ci=vn(s*vec2(.5,3.2)+7.)*vn(s*vec2(1.3,9.)+2.)*smoothstep(.45,.8,vn(s*.42+4.));c=mix(c,vec3(.86,.91,.95),ci*.55*smoothstep(.03,.2,y));
    float g=max(dot(d,uSun),0.);c+=vec3(1.,.82,.55)*(pow(g,9.)*.22+pow(g,90.)*.5+pow(g,2500.)*6.);
    float az=atan(d.x,-d.z)*60.;float tl=.0035+.007*vn(vec2(az*.35,1.))+.003*vn(vec2(az*3.,5.));c=mix(c,mix(vec3(.10,.085,.07),HZ,.42),(1.-smoothstep(tl-.0012,tl,d.y))*(1.-smoothstep(12.,45.,uEye.y)));
    if(uMood.w>0.){vec2 q=d.xz/(max(d.y,0.)+.35)*95.;vec2 i=floor(q),f=fract(q)-vec2(h21(i+3.),h21(i+8.))*.8-.1;float k=h21(i);c*=.55;c+=glow(vec3(.9,.93,1.)*smoothstep(.90,1.,k)*1.1)*(1.-smoothstep(.0,.13,length(f)))*smoothstep(.02,.2,d.y);}o=vec4(tone(c),1);}`);


  // Trees standing there today: photographs cut out of the footage
  const X=1527/W, big={x:318/X,z:398/X};let best=0,bd=1e9;D.trees.forEach((t,i)=>{const d=Math.hypot(t[0]-big.x,t[1]-big.z);if(d<bd){bd=d;best=i}});
  let sd=9;const rnd=()=>(sd=(sd*1664525+1013904223)>>>0)/4294967296;
  const T=D.trees.map((t,i)=>{const small=t[2]<4,c=i===best?0:small?(rnd()<.5?3:4):[1,2,2,1,3,4][rnd()*6|0];return{x:t[0],z:t[1],y:H0(t[0],t[1])-.25,h:i===best?8.2:c===4?t[2]*.75:t[2],c,f:i===best?1:rnd()<.5?1:-1}});
  const nT=T.length,bA=new Float32Array(nT*4),bB=new Float32Array(nT*2),vTr=vao([[0,4,bA,1],[1,2,bB,1]]);
  const pTr=prog(`layout(location=0)in vec4 a;layout(location=1)in vec2 b;uniform vec4 uC[5];uniform float uAs[5];uniform vec3 uR,uUp;out vec2 uv;out vec3 p;flat out float s;flat out float nf;
  void main(){vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1);int c=int(b.x);p=vec3(a.x,a.y*uEx,a.z)+uR*(k.x-.5)*a.w*uAs[c]+uUp*k.y*a.w;float u=b.y>0.?k.x:1.-k.x;uv=mix(uC[c].xy,uC[c].zw,vec2(u,1.-k.y));s=.85+.3*h21(a.xz);nf=smoothstep(7.,11.,length(a.xz-uEye.xz));gl_Position=uVP*vec4(p,1);}`,
  `in vec2 uv;in vec3 p;flat in float s;flat in float nf;out vec4 o;uniform sampler2D tT;void main(){vec4 t=texture(tT,uv,-.7);float a=min(1.,t.a*1.35)*nf;if(a<.02)discard;vec3 c=pow(t.rgb/max(t.a,.01),vec3(2.2))*.85*s;o=vec4(tone(fog(c,p))*a,a);}`);


  const pTs=prog(`layout(location=0)in vec4 a;layout(location=1)in vec2 b;uniform vec4 uC[5];uniform float uAs[5];uniform vec3 uR;out vec2 uv;
  void main(){vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1);int c=int(b.x);vec3 p=vec3(a.x,a.y*uEx,a.z)+uR*(k.x-.5)*a.w*uAs[c]+vec3(0,k.y*a.w,0);uv=mix(uC[c].xy,uC[c].zw,vec2(k.x,1.-k.y));gl_Position=uSM*vec4(p,1);}`,`in vec2 uv;uniform sampler2D tT;void main(){if(texture(tT,uv,1.).a<.4)discard;}`);

  // Meadow: plants cut out of the 4K footage, planted around the viewer on a jittered grid
  const pG=prog(`uniform vec4 uC[12];uniform float uAs[12];uniform vec4 uG;uniform vec3 uR;uniform float uTilt;out vec2 uv;out vec3 p;out float v;flat out float sh,ti,fa;
  void main(){int G=int(uG.y);float cs=uG.x;vec2 ce=vec2(gl_InstanceID%G,gl_InstanceID/G)-float(G)*.5+floor(uEye.xz/cs);vec2 r=vec2(h21(ce),h21(ce+31.7));vec2 b=(ce+r)*cs;float d=length(b-uEye.xz);
    float t=tall(b),q=h21(ce+7.3),z=h21(ce+13.9);bool hi=t>q*.95+.03;int c=hi?6+int(z*5.99):int(z*5.99);
    vec3 m=pmask(b);float bare=max(m.r,max(m.g,m.b));float edge=1.-smoothstep(uG.w*.8,uG.w,d);float den=hi?1.:.55+.45*smoothstep(.3,.6,vn(b/5.+3.));
    float h=(hi?mix(.75,1.35,z)*mix(.7,1.,t):mix(.34,.72,fract(z*7.)))*step(bare,.22)*edge*step(h21(ce+3.1),den)*smoothstep(uG.z*.9,uG.z,d)*smoothstep(.5,1.1,d);
    vec2 ex=min(b,uSize-b);h*=smoothstep(2.,20.,min(ex.x,ex.y))*(1.-smoothstep(843.,848.,b.x)*(1.-smoothstep(858.,864.,b.x)));
    float w=h*uAs[c]*(cs>1.?1.35:1.);if(h<.03)w=0.;float an=(h21(ce+21.)-.5)*1.1;vec2 rt=normalize(uR.xz);rt=mat2(cos(an),sin(an),-sin(an),cos(an))*rt;vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1);
    float wi=(sin(uT*1.5+b.x*.35+b.y*.22)+.5*sin(uT*3.1+b.x))*.035*h*k.y*(hi?1.6:.6);vec2 f=vec2(rt.y,-rt.x);
    p=vec3(b.x,hh(b)-.05,b.y);p.xz+=rt*((k.x-.5)*w+wi)+f*k.y*h*uTilt;p.y+=k.y*h*sqrt(1.-uTilt*uTilt*.8);if(w==0.)p=vec3(0,-99,0);
    float u=r.x>.5?k.x:1.-k.x;uv=mix(uC[c].xy,uC[c].zw,vec2(u,1.-k.y));v=k.y;sh=shade(p*vec3(1,0,1)+vec3(0,hh(b)+h*.5,0));ti=.8+.4*q;fa=smoothstep(12.,70.,d);gl_Position=uVP*vec4(p,1);}`,
  `in vec2 uv;in vec3 p;in float v;flat in float sh,ti,fa;out vec4 o;uniform sampler2D tC;void main(){vec4 t=texture(tC,uv,-.6);float a=clamp((t.a-.42)/max(fwidth(t.a),.12)+.5,0.,1.);if(a<.06)discard;vec3 c=pow(t.rgb,vec3(2.2))*1.12*ti*mix(.55,1.1,v);c=max(mix(vec3(dot(c,vec3(.3,.6,.1))),c,1.16),0.)*vec3(1.07,.98,.86);c=mix(c,vec3(dot(c,vec3(.3,.6,.1)))*vec3(1.18,1.,.62),fa*.35);c*=mix(vec3(.27,.33,.43),vec3(1),sh);o=vec4(tone(fog(c,p)),a);}`);

  // ---------- buildings ----------
  // material: 0 siding 1 metal roof 2 stone blocks 3 plaster 4 greenhouse glass 5 concrete 6 grass 7 water 8 window 9 embers 10 cliff 11 deck 12 bark 13 cloth 14 leaf crop
  const floors=[],V=[],solid=[];solid.push=q=>{q.id=cid;Array.prototype.push.call(solid,q)};
  const part=(id,ring)=>{const o=byId[id];if(!o)return ring.i;posOf[o.i]=ring.p;return o.i},turned=(re,ring,deg)=>{const o=P.obj.find(q=>re.test(q.id)&&(((q.a-deg)%360)+360)%360<1);return o?part(o.id,ring):ring.i};
  const mesh=(F,base)=>{const w=(p)=>{const q=wld(F,p[0],p[2]);return[q[0],p[1],q[1]]};
    const tri3=(a,b,c,m,ua,ub,uc,nn)=>{const A=w(a),B=w(b),C=w(c),n=nn||norm(cross(sub(B,A),sub(C,A)));[[A,ua,0],[B,ub,1],[C,uc,2]].forEach(([p,u,i])=>V.push(...p,BW,...(Array.isArray(n[0])?n[i]:n),m+ID(),...u))};
    const g={F,quad(a,b,c,d,m){const l=Math.hypot(...sub(b,a)),h=Math.hypot(...sub(d,a));tri3(a,b,c,m,[0,0],[l,0],[l,h]);tri3(a,c,d,m,[0,0],[l,h],[0,h])},tri(a,b,c,m){const l=Math.hypot(...sub(b,a));tri3(a,b,c,m,[0,0],[l,0],[l/2,1])},
      box(e,n,y0,y1,w,l,m,mt=m){const a=e-w/2,b=e+w/2,c=n-l/2,d=n+l/2;g.quad([a,y0,c],[b,y0,c],[b,y1,c],[a,y1,c],m);g.quad([b,y0,d],[a,y0,d],[a,y1,d],[b,y1,d],m);g.quad([b,y0,c],[b,y0,d],[b,y1,d],[b,y1,c],m);g.quad([a,y0,d],[a,y0,c],[a,y1,c],[a,y1,d],m);g.quad([a,y1,c],[b,y1,c],[b,y1,d],[a,y1,d],mt)},
      // gable roof, ridge along e
      gable(w,l,y,h,ov,m,wall){const W2=w/2+ov,L2=l/2+ov,dy=h*ov/(l/2),t=.14;for(const s of[-1,1]){const A=[-W2*-s,y-dy,s*L2],B=[W2*-s,y-dy,s*L2],C=[W2*-s,y+h,0],E=[-W2*-s,y+h,0];g.quad(A,B,C,E,m);const u=p=>[p[0],p[1]-t,p[2]];g.quad(u(B),u(A),u(E),u(C),0);g.quad(u(A),u(B),B,A,m)}
        for(const s of[-1,1]){if(wall!=null)g.tri([s*w/2,y,s*-l/2],[s*w/2,y,s*l/2],[s*w/2,y+h,0],wall);g.quad([s*W2,y-dy-t,s*-L2],[s*W2,y+h-t,0],[s*W2,y+h,0],[s*W2,y-dy,s*-L2],m);g.quad([s*W2,y+h-t,0],[s*W2,y-dy-t,s*L2],[s*W2,y-dy,s*L2],[s*W2,y+h,0],m)}},
      cyl(e,n,y0,y1,r0,r1,m,seg=16,top=m,a0=0,a1=Math.PI*2){for(let i=0;i<seg;i++){const a=a0+(a1-a0)*i/seg,b=a0+(a1-a0)*(i+1)/seg,P2=(q,r,y)=>[e+Math.sin(q)*r,y,n+Math.cos(q)*r];const A=P2(b,r0,y0),B=P2(a,r0,y0),C=P2(a,r1,y1),E=P2(b,r1,y1),L=r0*(a1-a0),na=[Math.sin(a),0,Math.cos(a)],nb=[Math.sin(b),0,Math.cos(b)],nw=v=>{const q=wld(F,v[0],v[2]);return[q[0]-F.o[0],0,q[1]-F.o[1]]};
          tri3(A,B,C,m,[b/6.283*L,y0],[a/6.283*L,y0],[a/6.283*L,y1],[nw(nb),nw(na),nw(na)]);tri3(A,C,E,m,[b/6.283*L,y0],[a/6.283*L,y1],[b/6.283*L,y1],[nw(nb),nw(na),nw(nb)]);if(top!=null)g.tri(P2(a,r1,y1),P2(b,r1,y1),[e,y1,n],top)}},
      // ring sector; angles clockwise from the object's north
      sector(r0,r1,a0,a1,y0,y1,m,seg=24,mt=m){const q=(a,r,y)=>[Math.sin(a)*r,y,Math.cos(a)*r];for(let i=0;i<seg;i++){const a=(a0+(a1-a0)*i/seg)*Math.PI/180,b=(a0+(a1-a0)*(i+1)/seg)*Math.PI/180;g.quad(q(b,r1,y0),q(a,r1,y0),q(a,r1,y1),q(b,r1,y1),m);g.quad(q(a,r0,y0),q(b,r0,y0),q(b,r0,y1),q(a,r0,y1),m);g.quad(q(a,r0,y1),q(b,r0,y1),q(b,r1,y1),q(a,r1,y1),mt)}for(const[a,s]of[[a0,1],[a1,-1]]){const t=a*Math.PI/180,A=q(t,r0,y0),B=q(t,r1,y0),C=q(t,r1,y1),E=q(t,r0,y1);s>0?g.quad(A,B,C,E,m):g.quad(B,A,E,C,m)}},
      beam(a,b,r,m){const d=norm(sub(b,a)),u=norm(cross(Math.abs(d[1])>.9?[1,0,0]:[0,1,0],d)),v=cross(d,u),c=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([i,j])=>u.map((x,k)=>(x*i+v[k]*j)*r)),ad=(p,q)=>p.map((x,k)=>x+q[k]);for(let i=0;i<4;i++){const j=(i+1)%4;g.quad(ad(a,c[j]),ad(a,c[i]),ad(b,c[i]),ad(b,c[j]),m)}}};return g};
  const LF=[],leaf=(x,y,z,b,s,cell,c,n,rot)=>LF.push(x,y,z,BW,s,cell+ID(),rot,c[0],c[1],c[2],...n);
  const at1=o=>H1(...o.p);let sr=7;const rn=()=>(sr=(sr*1664525+1013904223)>>>0)/4294967296;
  const block=(o,w,l)=>solid.push([frame(o.p,o.a),w/2+.4,l/2+.4]);
  function house(o){const bath=o.c==='wellness',g=mesh(frame(o.p,o.a),at1(o)),{w,l,h}=o,wh=h*.64,b=.25,m=bath?0:3;
    g.box(0,0,-1,b,w+.3,l+.3,5);g.box(0,0,b,wh,w,l,m);g.gable(w,l,wh,h-wh,.55,1,m);
    const f=-l/2-.03;g.box(0,-l/2-1.15,-.8,b-.03,w+.3,2.3,5,11);g.box(0,-l/2-2.6,-.8,b-.16,2.2,.6,11);
    g.quad([-w*.36,b,f],[-w*.36+.95,b,f],[-w*.36+.95,b+2.02,f],[-w*.36,b+2.02,f],bath?8:0);g.quad([-w*.02,b+.75,f],[w*.4,b+.75,f],[w*.4,b+2,f],[-w*.02,b+2,f],8);
    for(const s of[-1,1]){const x=s*(w/2+.03),q=l*.2;s>0?g.quad([x,b+.9,-q],[x,b+.9,q],[x,b+1.9,q],[x,b+1.9,-q],8):g.quad([x,b+.9,q],[x,b+.9,-q],[x,b+1.9,-q],[x,b+1.9,q],8);g.beam([s*(w/2-.05),b,-l/2-2.1],[s*(w/2-.05),wh-.35,-l/2-2.1],.06,0)}
    const y=wh-.3;g.quad([w/2+.4,y,-l/2-2.5],[-w/2-.4,y,-l/2-2.5],[-w/2-.4,wh+.05,-l/2+.1],[w/2+.4,wh+.05,-l/2+.1],1);g.quad([-w/2-.4,y-.06,-l/2-2.5],[w/2+.4,y-.06,-l/2-2.5],[w/2+.4,wh,-l/2+.1],[-w/2-.4,wh,-l/2+.1],0);
    if(bath)g.cyl(w*.28,l*.1,wh,h+.9,.13,.13,1,10);block(o,w,l)}
  // ---------- earth-covered rings, after Gennady's pictures ----------
  const TF=[],tuft=(x,y,z,b,s,cell,t)=>TF.push(x,y,z,BW,s,cell+ID(),t[0],t[1],t[2]);
  // surface given by y=f(e,n) over a list of rows of [e,n] points; smooth normals from the function itself
  function skin(g,b,rows,f,m){const F=g.F,nrm=(e,n)=>{const d=.12,k=norm([-(f(e+d,n)-f(e-d,n))/(2*d),1,-(f(e,n+d)-f(e,n-d))/(2*d)]);return[F.E[0]*k[0]+F.N[0]*k[2],k[1],F.E[1]*k[0]+F.N[1]*k[2]]};
    const P2=rows.map(r=>r.map(([e,n])=>{const q=wld(F,e,n);return[q[0],f(e,n),q[1],...nrm(e,n),e,n]})),put=v=>V.push(v[0],v[1],v[2],BW,v[3],v[4],v[5],m+ID(),v[6],v[7]);
    for(let i=0;i<P2.length-1;i++)for(let j=0;j<P2[i].length-1;j++){const A=P2[i][j],B=P2[i][j+1],C=P2[i+1][j+1],E=P2[i+1][j];[A,B,C,A,C,E].forEach(put)}}
  const pol=(a,r)=>[Math.sin(a)*r,Math.cos(a)*r],DEG=Math.PI/180;
  // arch: straight sides to 1.7 m, half circle above; w is the half width
  const arch=(w,S=14)=>{const p=[[-w,-.1],[-w,1.7]];for(let i=1;i<S;i++){const a=Math.PI*(1-i/S);p.push([Math.cos(a)*w,1.7+Math.sin(a)*w])}p.push([w,1.7],[w,-.1]);return p};
  function portal(g,e0,out,depth){const I=arch(1.5),O=arch(1.95),e1=e0-out*depth;for(let i=0;i<I.length-1;i++){const a=I[i],b=I[i+1],c=O[i+1],d=O[i];g.quad([e0,a[1],a[0]],[e0,b[1],b[0]],[e0,c[1],c[0]],[e0,d[1],d[0]],2);g.quad([e0,d[1],d[0]],[e0,c[1],c[0]],[e1,c[1],c[0]],[e1,d[1],d[0]],2)}}

  function bathRing(){const o=byId.bath_ring,b=at1(o),g=mesh(frame(o.p),b),RI=10,RW=10.5,RO=20,EP=18.3,HW=1.95;
    const mound=r=>{const t=(r-13.8)/(RO-13.8);return r<13.8?3.3+.75*sst(RI,13.8,r):r>=RO?0:4.05*Math.pow(1-t*t,.95)};
    const bulge=n=>{n=Math.abs(n);return n<HW?1.8+Math.sqrt(HW*HW-n*n):1.8*(1-sst(HW,5.2,n))};
    const H=(e,n)=>{const r=Math.hypot(e,n),m=mound(r),a=Math.abs(e),q=bulge(n)*sst(6.5,9.5,a),h=Math.log(Math.exp(m*3)+Math.exp(q*3)-1)/3;return a>EP-.5&&Math.abs(n)>=HW-.01?h+(m*sst(HW,3.6,Math.abs(n))-h)*sst(EP-.5,EP+1.1,a):h};
    // turf: two halves whose edges run along the tunnel, and a strip over each tunnel
    const rs=[];for(let i=0;i<=30;i++)rs.push(RI+(RO-RI)*i/30);
    for(const s of[-1,1])skin(g,b,rs.map(r=>{const A=Math.acos(HW/r),q=[];for(let j=0;j<=76;j++){const p=pol(-A+2*A*j/76,r);q.push([p[0],s*p[1]])}return q}),H,6);
    for(const s of[-1,1]){const q=[];for(let i=0;i<=22;i++){const w=[];for(let j=0;j<=12;j++){const n=-HW+2*HW*j/12,e0=Math.sqrt(RI*RI-n*n);w.push([s*(e0+(EP-e0)*i/22),n])}q.push(w)}skin(g,b,q,H,6)}
    // eave: timber edge, soffit; then the courtyard wall
    const bz=[36,108,180,252,324],NS=144;let arcv=0;
    for(let i=0;i<NS;i++){const a=i/NS*360,c=(i+1)/NS*360,m=(a+c)/2,A=a*DEG,C=c*DEG,p=pol(A,RI),q=pol(C,RI),y0=H(...p),y1=H(...q),w0=pol(A,RW),w1=pol(C,RW),L=RW*(C-A),onAxis=Math.abs(pol(m*DEG,RW)[1])<HW;
      g.quad([p[0],y0-.2,p[1]],[q[0],y1-.2,q[1]],[q[0],y1+.03,q[1]],[p[0],y0+.03,p[1]],0);g.quad([p[0],y0-.2,p[1]],[q[0],y1-.2,q[1]],[w1[0]*1.02,y1-.16,w1[1]*1.02],[w0[0]*1.02,y0-.16,w0[1]*1.02],11);
      if(onAxis){continue}
      let d=1e9;for(const z of bz){const k=((m-z+540)%360-180)*DEG*RW;if(Math.abs(k)<Math.abs(d))d=k}
      // each bath: glass door and window in the middle, cedar beside it, limestone between; lamps on the stone
      cid=Math.abs(d)<3.1?turned(/^bath_b\d/,o,bz.reduce((q,z)=>Math.abs((m-z+540)%360-180)<Math.abs((m-q+540)%360-180)?z:q)):o.i;const mat=Math.abs(d)<1.5?16:d>0&&d<3.1||d<0&&d>-2.4?0:15,u=arcv,T0y=y0-.14,T1y=y1-.14,n0=wld(g.F,...w0),n1=wld(g.F,...w1),nn=k=>{const v=wld(g.F,-Math.sin(k),-Math.cos(k));return[v[0]-g.F.o[0],0,v[1]-g.F.o[1]]};
      const uu=mat===15?d:mat===16?d+1.5:u,ul=uu+L;[[n0,-.1,uu,A],[n1,-.1,ul,C],[n1,T1y,ul,C],[n0,-.1,uu,A],[n1,T1y,ul,C],[n0,T0y,uu,A]].forEach(([k,y,t,z])=>V.push(k[0],y,k[1],BW,...nn(z),mat+ID(),t,y));arcv+=L}
    cid=o.i;
    // tunnels
    for(const s of[-1,1]){const I=arch(1.5),e0=s*10.2,e1=s*EP;for(let i=0;i<I.length-1;i++){const p=I[i],q=I[i+1],N8=8;for(let k=0;k<N8;k++){const x=e0+(e1-e0)*k/N8,y=e0+(e1-e0)*(k+1)/N8;g.quad([x,p[1],p[0]],[y,p[1],p[0]],[y,q[1],q[0]],[x,q[1],q[0]],i===0||i===I.length-2?18:2)}}
      portal(g,s*(EP+.12),s,.75);portal(g,s*9.85,-s,.8);
      const O=arch(1.95),y=H(s*10.05,0)+.02;for(let i=1;i<O.length-2;i++){const p=O[i],q=O[i+1];g.quad([s*10.07,p[1],p[0]],[s*10.07,q[1],q[0]],[s*10.07,H(s*10.05,q[0]),q[0]],[s*10.07,H(s*10.05,p[0]),p[0]],2)}}
    // glass doors at the garden end
    for(const s of[-1,1]){g.quad([-10.75,.05,s*.03],[-10.75,.05,s*1.42],[-10.75,2.5,s*1.42],[-10.75,2.5,s*.03],4);g.beam([-10.75,.05,s*.05],[-10.75,2.5,s*.05],.045,0);g.beam([-10.75,.05,s*1.42],[-10.75,2.5,s*1.42],.05,0);g.beam([-10.75,2.5,0],[-10.75,2.5,s*1.45],.05,0);g.beam([-10.75,.1,0],[-10.75,.1,s*1.42],.05,0);g.beam([-10.7,1.05,s*.16],[-10.7,1.4,s*.16],.02,5)}
    // courtyard paving and the straight axis through both arches
    g.cyl(0,0,-.3,.03,10.65,10.65,17,72);for(let e=-26;e<26;e+=2){const y0=Math.abs(e)<19?0:H1(...wld(g.F,e,0))-b,y1=Math.abs(e+2)<19?0:H1(...wld(g.F,e+2,0))-b;g.quad([e,y0+.055,-1.45],[e+2,y1+.055,-1.45],[e+2,y1+.055,1.45],[e,y0+.055,1.45],20)}
    // pool 6 x 3 with a limestone rim and steps, plunge tub, fire bowl with a curved bench
    cid=part('bath_pool',o);{const c=[-1.4,-5.3],w=3,l=1.5,q=(e,n,y0,y1,a,d,m)=>g.box(c[0]+e,c[1]+n,y0,y1,a,d,m,5===m?5:m);for(const s of[-1,1]){q(0,s*(l+.25),-.3,.42,7,.5,2);q(s*(w+.25),0,-.3,.42,.5,3,2)}g.quad([c[0]-w,.3,c[1]-l],[c[0]+w,.3,c[1]-l],[c[0]+w,.3,c[1]+l],[c[0]-w,.3,c[1]+l],7);for(let i=0;i<3;i++)q(2.75-i*.45,0,.0,.27-i*.05,.42,2.9,21)}
    cid=part('bath_plunge',o);g.cyl(5.4,-4.9,-.2,.78,1.22,1.22,2,28,null);g.cyl(5.4,-4.9,.78,.8,1.26,1.26,5,28,null);g.sector(0,0,0,0,0,0,2,0);g.cyl(5.4,-4.9,.6,.64,1,1,21,28,7);for(let i=0;i<28;i++){const a=i/28*6.283,c=(i+1)/28*6.283,q=(z,r)=>[5.4+Math.sin(z)*r,.8,-4.9+Math.cos(z)*r];g.quad(q(a,1),q(c,1),q(c,1.24),q(a,1.24),5)}
    g.beam([5.4,.8,-3.55],[5.4,1.6,-3.6],.025,5);g.beam([5.4,1.6,-3.6],[5.4,1.65,-4.1],.025,5);
    cid=part('bath_fire',o);{const c=[.2,5];g.cyl(...c,.0,.62,.62,1.25,3,30,null);g.cyl(...c,.5,.56,1.12,1.12,3,30,12);for(let i=0;i<7;i++){const a=i*.9;g.beam([c[0]+Math.cos(a)*.62,.6,c[1]+Math.sin(a)*.62],[c[0]-Math.cos(a)*.12,1.02,c[1]-Math.sin(a)*.12],.075,12)}
      const S=26,q=(i,r,y)=>{const a=(-105+210*i/S)*DEG;return[c[0]+Math.sin(a)*r,y,c[1]+Math.cos(a)*r]};for(let i=0;i<S;i++){g.quad(q(i,2.45,0),q(i+1,2.45,0),q(i+1,2.45,.5),q(i,2.45,.5),2);g.quad(q(i+1,3,0),q(i,3,0),q(i,3,.5),q(i+1,3,.5),2);g.quad(q(i,2.4,.5),q(i+1,2.4,.5),q(i+1,3.05,.5),q(i,3.05,.5),5)}for(const i of[0,S])g.quad(q(i,2.45,0),q(i,3,0),q(i,3,.5),q(i,2.45,.5),2)}
    cid=o.i;
    // planting beds against the wall
    const W2=(e,n)=>wld(g.F,e,n);const bed=(a0,a1,r0)=>{g.sector(r0,10.25,a0,a1,0,.12,2,18,23);const L=(a1-a0)*DEG*9.5;for(let i=0;i<L*7;i++){const a=(a0+(a1-a0)*rn())*DEG,r=r0+.15+(10.1-r0-.2)*rn(),q=W2(...pol(a,r)),z=rn();tuft(q[0],.35,q[1],b,.42+.4*rn(),z<.35?2:z<.6?3:z<.85?0:1,[1,1,1])}};
    bed(54,78,8.9);bed(-78,-52,8.7);bed(-20,20,9.15);bed(125,163,9.1);bed(198,234,8.8);
    {const q=W2(...pol(-140*DEG,8.7)),c=[.10,.15,.045];g.beam([...((p)=>[p[0],0,p[1]])(pol(-140*DEG,8.7))],[pol(-140*DEG,8.7)[0]+.3,1.5,pol(-140*DEG,8.7)[1]+.2],.07,12);for(let i=0;i<34;i++){const a=rn()*6.283,r=1.35*Math.sqrt(rn()),y=2+rn()*.9;leaf(q[0]+Math.cos(a)*r,y,q[1]+Math.sin(a)*r,b,.75,0,c.map(v=>v*(.7+.6*rn())),[Math.cos(a)*.7,.6,Math.sin(a)*.7],rn()*6)}}
    // walk around the mound and the barefoot ring: slabs, sand, gravel, pebbles, cobbles, bark
    const RNG=(r0,r1,m,N=150)=>{for(let i=0;i<N;i++){const a=i/N*6.2832,c=(i+1)/N*6.2832,mid=pol((a+c)/2,r0);if(m===19&&Math.abs(mid[1])<1.6)continue;const q=(z,r)=>{const p=pol(z,r);return[p[0],H1(...wld(g.F,...p))-b+(m===19?.075:.06),p[1]]},A=[q(a,r0),q(c,r0),q(c,r1),q(a,r1)],u=[[a*r0,0],[c*r0,0],[c*r0,r1-r0],[a*r0,r1-r0]];for(const t of[[0,1,2],[0,2,3]])t.forEach(k=>{const p=wld(g.F,A[k][0],A[k][2]);V.push(p[0],A[k][1],p[1],BW,0,1,0,m+ID(),...u[k])})}};
    RNG(RO-.1,21.4,20);RNG(21.5,22.95,19);RNG(21.4,21.5,5);RNG(22.95,23.05,5);
    // turf and flowers on the mound, denser flowers at its foot
    for(let i=0;i<14500;i++){const r=Math.sqrt(RI*RI+(RO*RO-RI*RI)*rn())-.02,p=pol(rn()*6.283,r);if(Math.abs(p[1])<HW&&Math.abs(p[0])>EP-.1)continue;const y=H(...p),q=W2(...p),low=sst(15.5,19.5,r),z=rn(),fl=z<.012+.07*low;tuft(q[0],y-.03,q[1],b,fl?.28+.16*rn():.13+.13*rn(),fl?(rn()<.7?3:2):0,[1.5+.25*rn(),1.55,1.05])}
    for(let i=0;i<420;i++){const r=23.3+3*rn()*rn()*2,p=pol(rn()*6.283,r);if(Math.abs(p[1])<2||p[1]<-22.6)continue;const q=W2(...p),z=rn();tuft(q[0],H1(...q)-b-.03,q[1],b,.4+.35*rn(),z<.3?2:z<.55?3:z<.75?1:0,[1,1,1])}
    solid.push((x,z)=>{const[e,n]=loc(g.F,x,z),r=Math.hypot(e,n);return r>10&&r<RO+.3&&Math.abs(n)>1.2&&Math.abs(e)<EP+.8||r>10&&r<RO&&Math.abs(n)>1.9||Math.abs(e+1.4)<3.7&&Math.abs(n+5.3)<2.2||Math.hypot(e-5.4,n+4.9)<1.6||Math.hypot(e-.2,n-5)<1.6})}

  function homesRing(){const o=byId.homes_ring,b=at1(o),g=mesh(frame(o.p),b),RI=14.6,RF=18.2,RO=27.4,az=[72,36,0,-36,-72,-108,-144,180,144,108],hw=11.6*DEG;
    const kk=a=>{let k=0,id=0;az.forEach((z,i)=>{const d=((a/DEG-z+900)%360-180)*DEG;if(Math.abs(d)<hw){k=Math.pow(1-(d/hw)**2,.55);id=i}});return[k,id]};
    const rim=a=>RI+1.7*sst(0,.5,kk(a)[0]);
    const H=(e,n)=>{const r=Math.hypot(e,n),a=Math.atan2(e,n),[k]=kk(a),w=.16*Math.sin(a*9+1)+.13*Math.sin(a*17+r*.6),t=clamp((r-21)/(RO-21),0,1),back=(3.75+w)*Math.pow(1-t*t,.9),slope=back*sst(RI-.2,20.2,r),roof=Math.min(back,3.15*(k>0?.12+.88*k:0)+(back-3.15)*sst(16,20.5,r)),m=slope+(Math.max(roof,slope)-slope)*sst(0,.25,k);return m*(1-(1-sst(1.7,4.2,Math.abs(n)))*(Math.abs(e)>10?1:0))};
    const NA=360,rows=[];for(let i=0;i<=26;i++){const q=[];for(let j=0;j<=NA;j++){const a=j/NA*2*Math.PI,r0=rim(a);q.push(pol(a,r0+(RO-r0)*Math.pow(i/26,1.1)))}rows.push(q)}
    skin(g,b,rows,H,6);
    // each dwelling: arched timber edge, soffit, recessed cedar and glass front, stone terrace
    az.forEach((z0,id)=>{cid=turned(/^home_h/,o,z0);const S=18,F2=mesh(frame(o.p),b),pt=(i,r)=>{const a=z0*DEG+(-1+2*i/S)*hw*.985;return pol(a,r)};
      for(let i=0;i<S;i++){const p=pt(i,16.32),q=pt(i+1,16.32),y0=H(...pt(i,16.36)),y1=H(...pt(i+1,16.36)),f0=pt(i,RF),f1=pt(i+1,RF),fr=(i+.5)/S,L=2*hw*RF/S;
        F2.quad([p[0],y0-.22,p[1]],[q[0],y1-.22,q[1]],[q[0],y1+.05,q[1]],[p[0],y0+.05,p[1]],11);F2.quad([p[0],y0-.2,p[1]],[q[0],y1-.2,q[1]],[f1[0],y1-.14,f1[1]],[f0[0],y0-.14,f0[1]],0);
        const m=fr>.3&&fr<.84?16:0,u=i*L;const A=[f0[0],-.2,f0[1]],B=[f1[0],-.2,f1[1]],n0=wld(g.F,f0[0],f0[1]),n1=wld(g.F,f1[0],f1[1]),k=wld(g.F,-Math.sin(z0*DEG),-Math.cos(z0*DEG)),nn=[k[0]-g.F.o[0],0,k[1]-g.F.o[1]];
        [[n0,-.2,u],[n1,-.2,u+L],[n1,Math.max(.1,y1-.12),u+L],[n0,-.2,u],[n1,Math.max(.1,y1-.12),u+L],[n0,Math.max(.1,y0-.12),u]].forEach(([w,y,t])=>V.push(w[0],y,w[1],BW,...nn,m+ID(),t,y));
        const t0=pt(i,14.2),t1=pt(i+1,14.2);F2.quad([t0[0],.09,t0[1]],[t1[0],.09,t1[1]],[f1[0],.09,f1[1]],[f0[0],.09,f0[1]],17);F2.quad([t0[0],-.2,t0[1]],[t1[0],-.2,t1[1]],[t1[0],.09,t1[1]],[t0[0],.09,t0[1]],2)}
      for(const s of[-1,1]){const p=pt(s<0?1.4:S-1.4,16.5),q=pt(s<0?1.4:S-1.4,RF);F2.quad([p[0],-.1,p[1]],[q[0],-.1,q[1]],[q[0],2.1,q[1]],[p[0],2.1,p[1]],0)}
      // chairs and pots
      const c=pol((z0+4)*DEG,15.4),d=pol((z0-7.5)*DEG,15.6);for(const s of[-.55,.55]){F2.box(c[0]+s,c[1]+s*.6,.1,.42,.6,.6,11);F2.box(c[0]+s+Math.sin(z0*DEG)*.3,c[1]+s*.6+Math.cos(z0*DEG)*.3,.4,.95,.55,.12,11)}F2.cyl(...d,.08,.55,.2,.28,3,12,null);const w=wld(g.F,...d);for(let i=0;i<5;i++)leaf(w[0]+(rn()-.5)*.4,.75+rn()*.35,w[1]+(rn()-.5)*.4,b,.42,0,[.09,.15,.05].map(v=>v*(.7+.6*rn())),[0,1,0],rn()*6)});
    cid=o.i;
    // meadow on the roofs, flowers around the openings
    const W2=(e,n)=>wld(g.F,e,n);
    for(let i=0;i<13500;i++){const a=rn()*6.283,r0=rim(a),r=Math.sqrt(r0*r0+(RO*RO-r0*r0)*rn()),p=pol(a,r);if(Math.abs(p[1])<2)continue;const y=H(...p),q=W2(...p),k=kk(a)[0],inn=r<19.5&&k<.05,z=rn();tuft(q[0],y-.04,q[1],b,inn?.45+.35*rn():.2+.24*rn(),inn?(z<.22?2:z<.42?3:0):z<.3?1:z<.33?3:z<.345?2:0,[1.45+.25*rn(),1.4,1.0])}
    // courtyard garden: planted islands, winding sand paths, a sail over a stone fire
    const isl=[];for(let i=0;i<13;i++){const a=i*2.399+.4,r=4.4+Math.sqrt(i/13)*8.2,p=pol(a,r);if(Math.abs(p[1])>2.6&&Math.hypot(p[0]-6.2,p[1]+6)>3.6)isl.push([...p,1.2+rn()*.9])}
    for(const[e,n,r]of isl){for(let i=0;i<r*r*17;i++){const p=pol(rn()*6.283,r*Math.sqrt(rn())),q=W2(e+p[0],n+p[1]),z=rn();tuft(q[0],-.03,q[1],b,.45+.5*rn(),z<.28?2:z<.55?3:z<.75?1:0,[1,1,1])}if(rn()<.6)rock(g,e+r*.8,n-r*.5,.45+.35*rn())}
    {const c=[6.2,-6],k=[[-2.6,-2.4],[2.6,-2.2],[2.4,2.6],[-2.5,2.4]];k.forEach(q=>g.beam([c[0]+q[0],-.3,c[1]+q[1]],[c[0]+q[0]*1.06,3.1,c[1]+q[1]*1.06],.07,0));
      const sail=(A,B,C,D2)=>{const S=8,q=(i,j)=>{const u=i/S,v=j/S,s=Math.sin(Math.PI*u)*.5+Math.sin(Math.PI*v)*.1;return[0,1,2].map(t=>(A[t]*(1-u)+B[t]*u)*(1-v)+(D2[t]*(1-u)+C[t]*u)*v-(t===1?s:0))};for(let i=0;i<S;i++)for(let j=0;j<S;j++)g.quad(q(i,j),q(i+1,j),q(i+1,j+1),q(i,j+1),22)};
      const P3=(i,t,y)=>[c[0]+k[i][0]*1.05*(1-t)+k[(i+3)%4][0]*1.05*t,y,c[1]+k[i][1]*1.05*(1-t)+k[(i+3)%4][1]*1.05*t];
      for(const[t0,t1]of[[0,.29],[.355,.645],[.71,1]])sail(P3(0,t0,3.05),P3(1,1-t0>1?1:0,3.05).map((v,i)=>i===1?v:c[i?1:0]+((i?k[1][1]:k[1][0])*(1-t0)+(i?k[2][1]:k[2][0])*t0)*1.05),[c[0]+(k[1][0]*(1-t1)+k[2][0]*t1)*1.05,3.05,c[1]+(k[1][1]*(1-t1)+k[2][1]*t1)*1.05],P3(0,t1,3.05));
      for(let i=0;i<14;i++){const a=i/14*6.283;g.box(c[0]+Math.sin(a)*.95,c[1]+Math.cos(a)*.95,-.1,.42,.44,.44,2)}g.cyl(...c,0,.2,.8,.8,9,14);for(let i=0;i<4;i++){const a=i*1.57+.6,p=[c[0]+Math.sin(a)*2.1,c[1]+Math.cos(a)*2.1];g.box(...p,.02,.42,.62,.62,11);g.box(p[0]+Math.sin(a)*.32,p[1]+Math.cos(a)*.32,.4,1,.6,.14,11)}}
    solid.push((x,z)=>{const[e,n]=loc(g.F,x,z),r=Math.hypot(e,n),a=Math.atan2(e,n);return r>(kk(a)[0]>.3?17.8:15.4)&&r<RO-.6&&Math.abs(n)>1.9||Math.hypot(e-6.2,n+6)<1.3})}
  function rock(g,e,n,s){const N=8,M2=4,q=(i,j)=>{const a=i/N*6.283,t=j/M2*1.5,w=1+.2*Math.sin(a*3+e*7)+.12*Math.sin(a*5+n*3);return[e+Math.sin(a)*Math.cos(t)*s*w*1.25,Math.sin(t)*s*.75-.08,n+Math.cos(a)*Math.cos(t)*s*w]};for(let i=0;i<N;i++)for(let j=0;j<M2;j++)g.quad(q(i,j),q(i+1,j),q(i+1,j+1),q(i,j+1),10)}
  // ---------- forum: a round bowl of dark layered stone under a rock, after Gennady's picture ----------
  // Local axes: the way in is on the south side, the stage and the rock on the north. BC is the shift of the bowl centre.
  const FO={c:-3.2,ri:7.2,y:1.2,walk:2.25,stage:2.4,s0:-10.1,s1:-7.2,gap:1.25,ta:54};
  const foTop=u=>2.5+2.8*(1-sst(60,175,u)),foOut=u=>8.55+2.85*(1-sst(62,92,u));
  // floor of the forum above its pad, by local position relative to the bowl centre; 0 is the ground
  function foFloor(e,n){const r=Math.hypot(e,n),u=Math.atan2(Math.abs(e),n)/DEG;
    if(Math.abs(e)<FO.gap+.1&&n>FO.s0&&n<=FO.s1)return Math.min(8,Math.floor((n-FO.s0)/.3625)+1)*.15;
    if(r>FO.ri+.1){const a=FO.ta*DEG,s=Math.abs(e),al=s*Math.sin(a)+n*Math.cos(a),pr=s*Math.cos(a)-n*Math.sin(a);return Math.abs(pr)<1.2&&al<FO.ri+2.9&&al>0?FO.walk:0}
    if(Math.hypot(e,n-5.2)<3.9)return FO.stage;
    if(r>5.5&&u<138)return FO.walk;if(r>4.9&&u<146)return 1.9;if(r>4.3&&u<154)return 1.55;return FO.y}
  function forum(o){const F0=frame(o.p,o.a),ctr=wld(F0,0,FO.c),F=frame(ctr,o.a),g=mesh(F,at1(o)),RI=FO.ri,add=(p,y)=>[p[0],y,p[1]];
    const hsh=(i,k)=>{const s=Math.sin(i*127.1+k*311.7)*43758.5453;return s-Math.floor(s)},hn=(x,k)=>{const i=Math.floor(x),f=x-i,s=f*f*(3-2*f);return hsh(i,k)*(1-s)+hsh(i+1,k)*s};
    // layered rock: pt(a,off,y) gives a point pushed out by off, a runs a0..a1 degrees, layers of height lh up to top(a)
    // the last quad gets one running coordinate along the wall and softened normals, so the layers do not break at every facet
    const soft=(pt,a,c)=>{const N=v=>{const p=pt(v-.6,0,2),q=pt(v+.6,0,2),d=norm([q[2]-p[2],0,-(q[0]-p[0])]);return[F.E[0]*d[0]+F.N[0]*d[2],F.E[1]*d[0]+F.N[1]*d[2]]},A=N(a),C=N(c),L=V.length-60;for(let i=0;i<6;i++){const b=L+i*10,k=i===1||i===2||i===4,n=k?C:A,s=Math.sign(V[b+4]*n[0]+V[b+6]*n[1])||1,x=norm([V[b+4]*.35+n[0]*s*.65,V[b+5]*.5,V[b+6]*.35+n[1]*s*.65]);V[b+4]=x[0];V[b+5]=x[1];V[b+6]=x[2];V[b+8]=1000+((k?c:a)+180)*DEG*8.2}};
    const strata=(pt,a0,a1,seg,yb,top,lh,amp,skip,seed=0,m=25)=>{const K=Math.ceil((Math.max(...Array.from({length:seg+1},(_,i)=>top(a0+(a1-a0)*i/seg)))-yb)/lh),of=(a,k)=>amp*(hn(a/13,k+seed)*.6+hn(a/5.5,k*7+seed)*.4+(seed===77?.75*hn(a/17,Math.floor((k+1)/3)+300):0))*(seed===77?1-sst(160,180,Math.abs(a)):1);
      for(let i=0;i<seg;i++){const a=a0+(a1-a0)*i/seg,c=a0+(a1-a0)*(i+1)/seg,ta=top(a),tc=top(c);for(let k=0;k<K;k++){const y0=yb+k*lh,y1=y0+lh;if(y0>=Math.max(ta,tc))break;if(skip&&skip((a+c)/2,(y0+y1)/2))continue;
          const A0=Math.min(y0,ta),A1=Math.min(y1,ta),C0=Math.min(y0,tc),C1=Math.min(y1,tc),oa=of(a,k),oc=of(c,k);g.quad(pt(a,oa,A0),pt(c,oc,C0),pt(c,oc,C1),pt(a,oa,A1),m);soft(pt,a,c);
          if(y1<Math.min(ta,tc))g.quad(pt(a,oa,A1),pt(c,oc,C1),pt(c,of(c,k+1),C1),pt(a,of(a,k+1),A1),m)}}};
    const U=a=>Math.abs(a),cap=a=>foTop(U(a))+.14*hn(a/4,3)-.05,G0=Math.asin(FO.gap/RI)/DEG,G1=Math.asin(FO.gap/8.6)/DEG,PW=1.9/RI/DEG;
    const inTun=a=>Math.abs(Math.abs(a)-FO.ta)<PW;
    // inner face, outer face, top of the wall
    strata((a,q,y)=>add(pol(a*DEG,RI-.1+q),y),-180+G0,180-G0,148,FO.y-.1,cap,.34,.24,inTun,11);
    strata((a,q,y)=>add(pol(a*DEG,foOut(U(a))+.55*(1-Math.min(1,y/4))+q),y),-180+G1,180-G1,132,-.4,cap,.36,.34,null,40);
    for(let i=0;i<120;i++){const w=t=>-1+2*t/120,a=w(i),c=w(i+1),ga=180-G0,gb=180-G1,p=(x,y)=>add(pol(x*ga*DEG,RI),cap(x*ga)+.02),q=x=>add(pol(x*gb*DEG,foOut(U(x*gb))+.2),cap(x*gb)-.02);g.quad(p(a),p(c),q(c),q(a),30)}
    // cheeks of the way in
    for(const s of[-1,1]){const x=s*FO.gap,h=cap(172);for(let k=0;k<7;k++){const y0=-.2+k*.4,y1=Math.min(h+.02,y0+.4),z=.12*hsh(k,s+5);if(y0<h)g.quad([x+s*z,y0,-RI+.15],[x+s*z,y0,-8.95],[x+s*z,y1,-8.85],[x+s*z,y1,-RI+.15],25)}}
    // floors: arena, seats on both sides, walkway, stage, stairs
    g.cyl(0,0,0,FO.y,RI+.15,RI+.15,25,48,26);
    for(const s of[-1,1])for(const[r,a,y]of[[4.3,154,1.55],[4.9,146,1.9],[5.5,138,FO.walk]])g.sector(r,RI+.2,s>0?0:-a,s>0?a:0,FO.y,y,25,34,26);
    {const N=40,c=5.2,R=3.9;for(let i=0;i<N;i++){const f=j=>{const a=Math.PI/2+Math.PI*j/N;return[Math.sin(a)*R,c+Math.cos(a)*R]},p=f(i),q=f(i+1),e=v=>[v[0]*1.03,c+(v[1]-c)*1.03];g.quad(add(p,FO.y),add(q,FO.y),add(q,FO.stage-.12),add(p,FO.stage-.12),25);[i,i+1,i+1,i,i+1,i].forEach((v,j)=>{V[V.length-60+j*10+8]=1000+v*Math.PI/N*R});g.quad(add(e(p),FO.stage-.12),add(e(q),FO.stage-.12),add(e(q),FO.stage),add(e(p),FO.stage),25);g.tri(add(e(p),FO.stage),add(e(q),FO.stage),[0,FO.stage,c],26)}g.quad([-R,FO.stage,c],[R,FO.stage,c],[R,FO.stage,RI],[-R,FO.stage,RI],26)}
    for(let k=0;k<8;k++){const n0=FO.s0+k*.3625,y=(k+1)*.15;g.quad([-FO.gap-.1,y-.15,n0],[FO.gap+.1,y-.15,n0],[FO.gap+.1,y,n0],[-FO.gap-.1,y,n0],25);g.quad([-FO.gap-.1,y,n0],[FO.gap+.1,y,n0],[FO.gap+.1,y,n0+.37],[-FO.gap-.1,y,n0+.37],26)}
    for(const s of[-1,1])for(const[n0,n1]of[[FO.s0,-8.7]])g.box(s*(FO.gap+.28),(n0+n1)/2,-.3,.85,.42,n1-n0,25);
    // two arched passages with warm light; they end inside the rock
    {const w=1.25,st=1.3,S=12,I=[[-w,0],[-w,st]];for(let i=1;i<S;i++){const a=Math.PI*(1-i/S);I.push([Math.cos(a)*w,st+Math.sin(a)*w])}I.push([w,st],[w,0]);
      const Y=FO.walk,H1_=2.95,dep=q=>q.forEach((v,i)=>{V[V.length-10*(q.length-i)+8]=v});for(const s of[-1,1]){const A=s*FO.ta*DEG,d=[Math.sin(A),Math.cos(A)],t=[Math.cos(A),-Math.sin(A)],P=(q,x,y)=>[d[0]*q+t[0]*x,Y+y,d[1]*q+t[1]*x],cy=(x,y)=>add(pol(A+x/RI,RI-.06),Y+y),bx=([x,y])=>{const k=Math.min(1.95/Math.max(.01,Math.abs(x)),H1_/Math.max(.01,y));return y<=.01?[Math.sign(x)*1.95,0]:[x*k,y*k]},O=I.map(([x,y])=>y<=st?[x+Math.sign(x)*.42,y]:[x*1.336,st+(y-st)*1.336]);
        for(let i=0;i<I.length-1;i++){const a=I[i],b=I[i+1],a2=O[i],b2=O[i+1],A2=bx(a),B2=bx(b);g.quad(cy(...a),cy(...b),cy(...B2),cy(...A2),25);
          g.quad(P(6.72,...a),P(6.72,...b),P(6.72,...b2),P(6.72,...a2),28);g.quad(P(6.72,...a2),P(6.72,...b2),P(7.3,...b2),P(7.3,...a2),25);
          for(let j=0;j<5;j++){g.quad(P(6.72+j*.72,...a),P(6.72+j*.72,...b),P(7.44+j*.72,...b),P(7.44+j*.72,...a),27);dep([j,j,j+1,j,j+1,j+1].map(v=>3.6-v*.72))}g.tri(P(10.3,...a),P(10.3,...b),P(10.3,0,1),27);dep([0,0,0])}g.tri(P(10.3,-w,0),P(10.3,w,0),P(10.3,0,1),27);dep([0,0,0]);
        g.quad(P(6.9,-w,.01),P(6.9,w,.01),P(10.3,w,.01),P(10.3,-w,.01),26);g.box(d[0]*10.05,d[1]*10.05,Y,Y+.45,.5,.5,27);
        for(const x of[-.62,.62]){const c=P(10.1,x,.75);g.box(c[0],c[2],c[1]-.06,c[1]+.06,.14,.14,29)}}}
    // canopy over the stage: a wide lens of stone, thin at the tips
    const CE=8.15,edge=e=>2.15-.85*Math.cos(Math.PI/2*e/CE)+.12*hn(e*1.3+40,2),back=e=>Math.sqrt(Math.max(0,11.2*11.2-e*e)),thk=e=>.16+.72*Math.pow(Math.cos(Math.PI/2*Math.min(1,Math.abs(e)/CE)),1.2);
    const cy0=(e,t)=>4.75+.25*t,cyT=(e,t)=>4.75+thk(e)+(2.35*(1-.5*(e/CE)**2))*Math.pow(t,.8)+.10*(hn(e*1.7+50,Math.floor(t*16))-.5);
    {const NE=44,NT=16,p=(i,j,f)=>{const e=-CE+2*CE*i/NE,t=j/NT,n=edge(e)+(back(e)-edge(e))*t;return[e,f(e,t),n]};for(let i=0;i<NE;i++){for(let j=0;j<NT;j++){g.quad(p(i,j,cyT),p(i+1,j,cyT),p(i+1,j+1,cyT),p(i,j+1,cyT),30);g.quad(p(i,j,cy0),p(i+1,j,cy0),p(i+1,j+1,cy0),p(i,j+1,cy0),26)}
        const m=(k,f)=>{const q=p(k,0,f);return q},L=(k,h,o2)=>{const a=p(k,0,cy0),b=p(k,0,cyT);return[a[0],a[1]+(b[1]-a[1])*h,a[2]-o2*thk(a[0])*(.75+.5*hn(k*.9,Math.round(h*9)))]};const pr=[[0,0],[.3,.42],[.62,.5],[1,0]];for(let q=0;q<3;q++)g.quad(L(i,...pr[q]),L(i+1,...pr[q]),L(i+1,...pr[q+1]),L(i,...pr[q+1]),25)}
      for(const k of[0,NE])for(let j=0;j<NT;j++)g.quad(p(k,j,cy0),p(k,j+1,cy0),p(k,j+1,cyT),p(k,j,cyT),25)}
    // the rock behind: a blocky mesa, wider at the foot
    const TC=9.7,TT=14,mesa=(a,q,y)=>{const t=clamp(y/TT,0,1),hw=6.15-1.0*t+1.5*Math.pow(1-t,5),hd=3.1-.95*t+1.0*Math.pow(1-t,4),x=-Math.sin(a*DEG),z=-Math.cos(a*DEG),k=Math.pow(Math.pow(Math.abs(x),5)+Math.pow(Math.abs(z),5),-.2),bt=.42*Math.sin(a*DEG*4+1)+.24*Math.sin(a*DEG*9+2)-.35;return[x*k*(hw+bt*.6+q),y,Math.max(TC+z*k*(hd+bt+q),y<5?RI+.35:0)]},mt=a=>TT-.2+(.55*hn(a/14,9)+.3*hn(a/5,4)-.3)*(1-sst(160,180,Math.abs(a)));
    strata(mesa,-180,180,92,-.4,mt,.44,.62,null,77);
    for(let i=0;i<92;i++){const f=j=>{const a=-180+360*j/92;return mesa(a,.3,mt(a))};g.tri(f(i),f(i+1),[0,TT+.25,TC],30)}
    // a lower ledge in front of the rock
    strata((a,q,y)=>{const t=(a+60)/120,e=-6.2+12.4*t;return[e,y,6.35-.35*Math.sin(t*3.14)-q-.35*(1-clamp((y-6)/3,0,1))]},-60,60,40,5.6,a=>7.7+.7*Math.abs(a/60)+.5*hn(a/9,6),.36,.4,null,120);
    {const lt=a=>7.7+.7*Math.abs(a/60)+.5*hn(a/9,6),f=(j,b)=>{const a=-60+3*j,t=(a+60)/120,e=-6.2+12.4*t;return[e,lt(a)-(b?-.1:.02),b?7.6:6.35-.35*Math.sin(t*3.14)-.25]};for(let j=0;j<40;j++)g.quad(f(j,0),f(j+1,0),f(j+1,1),f(j,1),30)}
    // grass and flowers: on the wall, the canopy, the ledges and the meadow around
    const T=(e,y,n,s,c,t=[1.35,1.3,.85])=>{const q=wld(F,e,n);tuft(q[0],y,q[1],0,s,c,t)},pick3=z=>z<.72?0:z<.86?3:1;
    for(let i=0;i<430;i++){const a=(rn()*2-1)*168,u=U(a),r=RI+.15+(foOut(u)-RI)*rn(),k=Math.floor(a/7);if(hsh(k,8)<.45||u<66)continue;const p=pol(a*DEG,r);T(p[0],cap(a)-.03,p[1],.2+.22*rn(),pick3(rn()))}
    for(let i=0;i<520;i++){const e=(rn()*2-1)*7.6,t=Math.pow(rn(),.6),n=edge(e)+(back(e)-edge(e))*t;if(Math.abs(e)<6&&n>6)continue;if(hsh(Math.floor(e*1.6),Math.floor(t*9))<.5&&t<.8)continue;T(e,cyT(e,t)-.04,n,.13+.2*rn(),rn()<.93?0:3)}
    for(let i=0;i<260;i++){const e=(rn()*2-1)*6,a=e/6.2*60;T(e,7.7+.7*Math.abs(a/60)+.5*hn(a/9,6)-.04,5.95+1.2*rn(),.25+.3*rn(),pick3(rn()))}
    for(let i=0;i<260;i++){const p=mesa(rn()*360,-.2-2.2*rn()*rn(),TT-.12);T(p[0],p[1],p[2],.25+.3*rn(),0)}
    const gy=(e,n)=>{const q=wld(F,e,n);return H1(...q)-at1(o)};
    for(let i=0;i<1500;i++){const a=(rn()*2-1)*180,u=U(a),rr=u<62?13.4:foOut(u)+.65,r=rr+4.2*rn()*rn(),p=pol(a*DEG,r);if(Math.abs(p[0])<1.7&&p[1]<0||Math.abs(p[0])<8&&p[1]>0&&p[1]<13.4)continue;const z=rn();T(p[0],gy(...p)-.04,p[1],.35+.45*rn(),z<.14?2:z<.3?3:z<.45?1:0,[1.1,1.1,1])}
    for(const[e,n,s]of[[4.4,-11.4,.8],[7.6,-9.2,.95],[-6.2,-10.6,.7],[-10.4,-6.4,.9],[10.9,-4.2,.6],[-12.6,3.4,.8],[12.4,5.2,.7]])rock(g,e,n,s);
    solid.push((x,z)=>{const[e,n]=loc(F,x,z),r=Math.hypot(e,n),u=Math.atan2(Math.abs(e),n)/DEG;if(r>15)return false;if(foFloor(e,n)>0&&(r>RI+.1||Math.abs(e)<2&&n<-6.6))return Math.abs(e)>FO.gap-.3&&u>150;
      if(r>RI-.4&&r<foOut(u)+.75)return!(u<100&&u>40&&Math.abs(Math.abs(e)*Math.cos(FO.ta*DEG)-n*Math.sin(FO.ta*DEG))<.9&&r<8.5)&&!(Math.abs(e)<FO.gap-.3&&n<0);return Math.abs(e)<7.4&&n>6.6&&n<13.4&&r>RI-.4});
    floors.push({id:cid,f:(x,z)=>foFloor(...loc(F,x,z))})}

  for(const o of P.obj){cid=o.i;const g=mesh(frame(o.p,o.a),at1(o));
    if(o.id==='bath_ring')bathRing();else if(o.id==='homes_ring')homesRing();else if(o.s==='house'){if(!byId[/^bath/.test(o.id)?'bath_ring':'homes_ring'])house(o)}else if(byId.bath_ring&&/^bath_(pool|plunge|fire)$/.test(o.id)){}
    else if(o.id==='tech'){g.box(0,0,-.6,2.6,o.w,o.l,0);g.quad([-o.w/2-.3,2.62,-o.l/2-.3],[o.w/2+.3,2.62,-o.l/2-.3],[o.w/2+.3,3.1,o.l/2+.3],[-o.w/2-.3,3.1,o.l/2+.3],1);g.quad([o.w/2+.3,2.55,-o.l/2-.3],[-o.w/2-.3,2.55,-o.l/2-.3],[-o.w/2-.3,3.03,o.l/2+.3],[o.w/2+.3,3.03,o.l/2+.3],0);g.quad([o.w/2+.02,.05,.5],[o.w/2+.02,.05,1.5],[o.w/2+.02,2.1,1.5],[o.w/2+.02,2.1,.5],1);block(o,o.w,o.l)}
    else if(o.id==='hangar'){const{w,l,h}=o,e=h*.74;g.box(0,0,-.8,.3,w+.3,l+.3,5);g.box(0,0,.3,1.4,w+.06,l+.06,2);g.box(0,0,1.4,e,w,l,1);g.gable(w,l,e,h-e,.6,1,1);
      for(const s of[-1,1]){const x=s*(w/2+.04);s>0?g.quad([x,.3,-3],[x,.3,3],[x,4.4,3],[x,4.4,-3],8):g.quad([x,.3,3],[x,.3,-3],[x,4.4,-3],[x,4.4,3],8)}
      for(let i=0;i<5;i++){const x=-9.6+i*4.8;for(const s of[-1,1]){const z=s*(l/2+.04);s<0?g.quad([x-1.3,1.9,z],[x+1.3,1.9,z],[x+1.3,3.7,z],[x-1.3,3.7,z],8):g.quad([x+1.3,1.9,z],[x-1.3,1.9,z],[x-1.3,3.7,z],[x+1.3,3.7,z],8)}}block(o,w,l)}
    else if(o.id==='pavilion'){const{w,l,h}=o,p=h*.7;g.box(0,0,-.7,.22,w+.8,l+.8,5,11);for(const s of[-1,1])for(let i=0;i<4;i++){const x=-w/2+.4+i*(w-.8)/3;g.box(x,s*(l/2-.35),.2,p,.26,.26,0);if(i<3){g.beam([x,p-.9,s*(l/2-.35)],[x+.9,p-.05,s*(l/2-.35)],.07,0);g.beam([x+(w-.8)/3,p-.9,s*(l/2-.35)],[x+(w-.8)/3-.9,p-.05,s*(l/2-.35)],.07,0)}}
      for(const s of[-1,1])g.box(0,s*(l/2-.35),p-.05,p+.2,w,.22,0);g.gable(w,l,p+.2,h-p,.7,1,null);for(let i=0;i<4;i++){const x=-w/2+.4+i*(w-.8)/3;g.beam([x,p+.1,-l/2+.3],[x,p+.1,l/2-.3],.09,0)}for(const x of[-3.2,1.2]){g.box(x+1,0,.22,.98,2.6,.9,11);for(const s of[-1,1])g.box(x+1,s*.95,.22,.66,2.6,.34,11)}}
    else if(o.id==='greenhouse'){const{w,l,h}=o,S=14,q=(i,k=1)=>{const a=Math.PI*i/S;return[Math.cos(a)*l/2*k,Math.sin(a)*h*k]};g.box(0,0,-.6,.3,w+.2,l+.2,2);for(let i=0;i<S;i++){const[a,b]=[q(i),q(i+1)];g.quad([w/2,a[1]+.3,a[0]],[-w/2,a[1]+.3,a[0]],[-w/2,b[1]+.3,b[0]],[w/2,b[1]+.3,b[0]],4);for(const s of[-1,1])s>0?g.tri([w/2,a[1]+.3,a[0]],[w/2,b[1]+.3,b[0]],[w/2,.3,0],4):g.tri([-w/2,b[1]+.3,b[0]],[-w/2,a[1]+.3,a[0]],[-w/2,.3,0],4)}
      for(let x=-w/2;x<=w/2+.01;x+=w/7)for(let i=0;i<S;i++){const[a,b]=[q(i,1.01),q(i+1,1.01)];g.beam([x,a[1]+.3,a[0]],[x,b[1]+.3,b[0]],.035,5)}for(const n of[-3.6,-1.2,1.2,3.6]){g.box(0,n,.2,.6,w-2,1.1,0,9);for(let e=-w/2+1.4;e<w/2-1.2;e+=.42){const q=wld(g.F,e,n+(rn()-.5)*.5);leaf(q[0],.8+.2*rn(),q[1],at1(o),.42,rn()<.5?0:1,[.10,.20,.05].map(v=>v*(.8+.6*rn())),[0,1,0],rn()*6)}};block(o,w,l)}
    else if(o.id==='gate'){const{l,h}=o;for(const s of[-1,1]){g.box(0,s*(l/2-1),-.8,h*.86,1.5,1.7,2);g.box(0,s*(l/2-1),h*.86,h*.86+.18,1.8,2,5);solid.push([frame(wld(g.F,0,s*(l/2-1))),1,1.1])}for(const x of[-.45,.45])g.beam([x,h*.86+.4,-l/2-.7],[x,h*.86+.4,l/2+.7],.17,0);for(let n=-l/2;n<=l/2+.1;n+=.8)g.beam([-1.1,h*.86+.66,n],[1.1,h*.86+.66,n],.07,0)}
    else if(o.s==='rock_wall'){const n=Math.round(o.l/.8);for(let i=0;i<n;i++){const y=-.7,c=-o.l/2+(i+.5)*o.l/n,hh=o.h*(.86+.24*rn());g.box((rn()-.5)*.12,c,y,hh,o.w*(.9+.2*rn()),o.l/n+.03,2)}block(o,1,o.l)}
    else if(o.id==='bath_pool'){const w=o.w/2,l=o.l/2;g.box(0,-l-.25,-.4,.16,o.w+1,.5,2);g.box(0,l+.25,-.4,.16,o.w+1,.5,2);g.box(-w-.25,0,-.4,.16,.5,o.l,2);g.box(w+.25,0,-.4,.16,.5,o.l,2);g.quad([-w,.07,-l],[w,.07,-l],[w,.07,l],[-w,.07,l],7)}
    else if(o.id==='bath_plunge'){g.cyl(0,0,-.3,.95,o.r,o.r,0,20,null);g.cyl(0,0,.6,.8,o.r-.06,o.r-.06,0,20,7)}
    else if(o.id==='bath_fire'){for(let i=0;i<12;i++){const a=i*Math.PI/6;g.box(Math.sin(a)*1.05,Math.cos(a)*1.05,-.2,.28+.08*rn(),.42,.42,2)}g.cyl(0,0,0,.1,.9,.85,9,12);for(let i=0;i<4;i++){const a=i*Math.PI/2+.8;g.beam([Math.sin(a)*2.7-Math.cos(a)*.9,.32,Math.cos(a)*2.7+Math.sin(a)*.9],[Math.sin(a)*2.7+Math.cos(a)*.9,.32,Math.cos(a)*2.7-Math.sin(a)*.9],.2,12)}}
    else if(o.id==='hammock_court'){const c=[[-4,-4],[4,-4],[4,4],[-4,4]];c.forEach(q=>g.beam([q[0],-.4,q[1]],[q[0],2.6,q[1]],.09,0));c.forEach((A,k)=>{const B=c[(k+1)%4],S=10,q=(i,s)=>{const t=.12+.76*i/S,y=1.75-1.05*Math.sin(Math.PI*i/S),dx=B[0]-A[0],dz=B[1]-A[1],L=Math.hypot(dx,dz),w=.55*Math.sin(Math.PI*(i+.6)/(S+1.2))*s;return[A[0]+dx*t-dz/L*w,y+Math.abs(s)*.12*w*0,A[1]+dz*t+dx/L*w]};for(let i=0;i<S;i++){g.quad(q(i,-1),q(i+1,-1),q(i+1,1),q(i,1),13);g.quad(q(i,1),q(i+1,1),q(i+1,-1),q(i,-1),13)}g.beam([A[0],2,A[1]],q(0,0),.015,5);g.beam([B[0],2,B[1]],q(S,0),.015,5)})}
    else if(o.s==='amphitheater')forum(o);
    else if(/^farm_b/.test(o.id)){for(let n=-3.2;n<=3.3;n+=1.3)for(let e=-o.w/2+1;e<o.w/2-.6;e+=.75){const y=H1(...wld(g.F,e,n))-at1(o),s=.18+.16*rn();const q=wld(g.F,e,n);for(let k=0;k<4;k++)leaf(q[0]+(rn()-.5)*.3,y+s*(.5+rn()*.5),q[1]+(rn()-.5)*.3,at1(o),.38+.2*rn(),rn()<.7?0:1,[[.10,.20,.045],[.15,.22,.05],[.07,.15,.06]][Math.round(n/1.3+9)%3].map(v=>v*(.8+.5*rn())),[0,1,0],rn()*6)}}
    else if(/^parking/.test(o.id)){const n=Math.floor(o.w/2.6);for(let i=0;i<n;i++){const e=-o.w/2+1.3+i*2.6;for(const s of[-1,1]){const y=H1(...wld(g.F,e,s*(o.l/2-.3)))-at1(o);g.box(e,s*(o.l/2-.3),y-.1,y+.16,1.7,.18,12)}}}
    else if(o.id==='nursery'){for(let i=0;i<5;i++)for(let j=0;j<5;j++){const e=-6+i*3,n=-4+j*2,y=H1(...wld(g.F,e,n))-at1(o);g.cyl(e,n,y,y+.4,.22,.28,13,8,null)}}
    else if(o.s==='pole'){g.beam([0,-.3,0],[0,o.h||2,0],.05,1);g.box(0,0,(o.h||2)-.3,o.h||2,.3,.2,1)}else if(o.s==='box'&&(o.h||0)>.3){g.box(0,0,-.3,o.h,o.w||.6,o.l||.6,1);block(o,o.w||.6,o.l||.6)}}

  // ---------- planted trees and shrubs, shown full-grown ----------
  const FR=[],frond=(F,b,a,d,wd,cell,c)=>{/* bent strip from a along d */const S=4,up=[0,1,0],sd=norm(cross(d,up)),L=Math.hypot(...d),u=norm(d);let p=a;const pts=[p];for(let i=1;i<=S;i++){const t=i/S;pts.push([a[0]+d[0]*t,a[1]+d[1]*t-L*.42*t*t,a[2]+d[2]*t])}const cu=(cell%2)*.5,cv2=(cell>>1)*.5;for(let i=0;i<S;i++){const A=pts[i],B=pts[i+1],n=norm(cross(sd,norm(sub(B,A)))).map(v=>v),q=(p,s,t)=>[p[0]+sd[0]*s*wd/2,p[1],p[2]+sd[2]*s*wd/2,BW,...n,...c,cid*2+cu+(.5+s*.5)*.5,cv2+(1-t)*.5];const a0=q(A,-1,i/S),a1=q(A,1,i/S),b0=q(B,-1,(i+1)/S),b1=q(B,1,(i+1)/S);FR.push(...a0,...a1,...b1,...a0,...b1,...b0)}};
  let nb=0;for(let[s,x,z,r,h,pi]of P.plants){cid=pi;if(s==='BAY'&&byId.bath_ring&&nb<2)[x,z]=wld(frame(byId.bath_ring.p),7.6,nb++?3.4:-2.9);posOf[pi]=[x,z];const[,kind,col]=P.sp[s]||FALL,b=H1(x,z);if(/tree|palm|banana|column/.test(kind)){const px=x,pz=z;solid.push((a,c)=>(a-px)**2+(c-pz)**2<.3)}const fl=/^(CM|RB|DW|TML|PB|MP)$/.test(s),c=hex(col).map((v,i)=>{const w=fl?.72:/^(CK|PER)$/.test(s)?.5:.36;return v*w*(fl?1.15:.8)+[.085,.125,.032][i]*(1-w)}),F={o:[x,z],E:[1,0],N:[0,-1]},g=mesh(F,b),J=()=>rn()*2-1;
    const blob=(cx,cy,cz,rx,ry,n,sz,cell,k=1)=>{for(let i=0;i<n;i++){const u=J(),t=rn()*6.283,q=Math.sqrt(1-u*u),d=[q*Math.cos(t),u,q*Math.sin(t)],m=.62+.38*Math.sqrt(rn()),v=(.78+.4*rn())*k*(.72+.28*sst(-1,.6,d[1]));leaf(x+cx+d[0]*rx*m,cy+d[1]*ry*m,z+cz+d[2]*rx*m,b,sz*(.8+.4*rn()),cell,c.map(w=>w*v),d,rn()*6.283)}};
    const trunk=(e,n,y,q)=>g.cyl(e,n,-.3,y,q,q*.7,12,7,null);
    if(kind==='tree'){const th=h*.26,lob=r>3?7:4,cell=/^(DW|OLV|JUJ|PEC|MUL)$/.test(s)?1:0;trunk(0,0,th+h*.2,Math.max(.07,h*.022));for(let i=0;i<lob;i++){const a=i/lob*6.283+rn(),q=i?r*.52:0,y=th+(h-th)*(i?.38+.2*rn():.66),R2=r*(i?.52:.6);if(i)g.beam([0,th*.9,0],[Math.cos(a)*q*.8,y,-Math.sin(a)*q*.8],.03+h*.004,12);blob(Math.cos(a)*q,y,Math.sin(a)*q,R2,(h-th)*(i?.3:.36),r>3?20:15,R2*.8,cell)}}
    else if(kind==='column'){trunk(0,0,h*.2,.08);for(let i=0;i<22;i++){const t=i/21,w=r*Math.min(1,.55+t*2.4)*(1-Math.pow(t,1.7)*.88);blob(0,h*(.05+.9*t),0,w*.8,h*.03,5,Math.max(.3,w*1.15),1)}}
    else if(kind==='palm'){const th=h*.72;g.cyl(0,0,-.3,th,.2,.15,12,9,null);for(let i=0;i<20;i++){const a=i*2.399,e=1.15-i*.085,L=r*.95;frond(F,b,[x,th,z],[Math.cos(a)*Math.cos(e)*L,Math.sin(e)*L,Math.sin(a)*Math.cos(e)*L],1.7,2,c.map(v=>v*(.8+.4*rn())))}}
    else if(kind==='agave'){for(let i=0;i<16;i++){const a=i*2.399,e=1.3-i*.075,L=h*.85;frond(F,b,[x,.05,z],[Math.cos(a)*Math.cos(e)*L,Math.sin(e)*L*1.3,Math.sin(a)*Math.cos(e)*L],.5,3,c.map(v=>v*(.8+.4*rn())))}}
    else if(kind==='banana'){for(let k=0;k<3;k++){const ox=J()*.6,oz=J()*.6,hh=h*(.5+.15*rn());g.cyl(ox,-oz,-.2,hh,.13,.09,14,7,null);for(let i=0;i<7;i++){const a=i*2.399+k,e=1.05-i*.11,L=h*.52;frond(F,b,[x+ox,hh-.05,z+oz],[Math.cos(a)*Math.cos(e)*L,Math.sin(e)*L*1.25,Math.sin(a)*Math.cos(e)*L],1.6,3,c.map(v=>v*(.8+.5*rn())))}}}
    else if(kind==='bamboo'){for(let i=0;i<9;i++){const a=rn()*6.283,q=rn()*r*.7;g.beam([Math.cos(a)*q,-.2,Math.sin(a)*q],[Math.cos(a)*q*1.7,h*(.8+.25*rn()),Math.sin(a)*q*1.7],.022,14)}for(let i=0;i<5;i++)blob(J()*r*.4,h*(.35+.13*i),J()*r*.4,r*.95,h*.14,7,.95,1)}
    else{const tub=kind==='tub',bed=kind==='bed',y0=tub?.5:0;if(tub)g.cyl(0,0,-.05,.55,.34,.42,13,12,null);const n=bed?9:tub?12:20;blob(0,y0+(h-y0)*.5,0,r*.85,(h-y0)*.5,n,r*(bed?1.1:.95),/^(ROS|ELB|AGR)$/.test(s)?1:0)}}

  // future fence along the border: light posts with two rails, heights follow the land
  {cid=FENCE;const F={o:[0,0],E:[1,0],N:[0,-1]},g=mesh(F,0),wing=byRaw.rock_fence_n,gate=byRaw.gate,B=(p,q,y0,y1,r)=>{const a=H0(...p),b=H0(...q),d=[q[0]-p[0],q[1]-p[1]],l=Math.hypot(...d)||1,n=[-d[1]/l*r,d[0]/l*r],k=(e,f,h,y)=>[e[0]+n[0]*f,h+y,-(e[1]+n[1]*f)];
      const A=[k(p,-1,a,y0),k(q,-1,b,y0),k(q,-1,b,y1),k(p,-1,a,y1)],C=[k(q,1,b,y0),k(p,1,a,y0),k(p,1,a,y1),k(q,1,b,y1)];for(const[Q,h]of[[A,0],[C,0],[[A[3],A[2],C[3],C[2]],1]]){const m=h?[0,1,0]:null;const w=v=>[v[0],v[1],-v[2]];const T=[0,1,2,0,2,3].map(i=>w(Q[i]));for(let i=0;i<6;i+=3){const nn=m||norm(cross(sub(T[i+1],T[i]),sub(T[i+2],T[i])));for(let j=0;j<3;j++){const v=T[i+j],gh=H0(v[0],v[2]);V.push(v[0],v[1]-gh,v[2],gh,...nn,24+ID(),0,0)}}}};
    for(const line of defaultFence(gate?Number(gate.d):29,wing?Number(wing.y)+(Number(wing.l)||0)/2:32)){const w=line.map(([X,Z])=>[O[0]+E[0]*X-N0[0]*Z,O[1]+E[1]*X-N0[1]*Z]);for(let i=0;i<w.length-1;i++){const a=w[i],b=w[i+1],L=Math.hypot(b[0]-a[0],b[1]-a[1]);if(L<.05)continue;const n=Math.max(1,Math.round(L/3)),q=t=>[a[0]+(b[0]-a[0])*t/n,a[1]+(b[1]-a[1])*t/n],u=[(b[0]-a[0])/L,(b[1]-a[1])/L];
        for(let k=0;k<n;k++){const p=q(k),r=q(k+1),s=[p[0]+u[0]*.12,p[1]+u[1]*.12];B(p,s,-.2,1.6,.06);B(p,r,1.36,1.48,.025);B(p,r,.72,.84,.025)}
        solid.push((x,z)=>{const t=clamp((x-a[0])*u[0]+(z-a[1])*u[1],0,L);return Math.hypot(x-a[0]-u[0]*t,z-a[1]-u[1]*t)<.35})}}}
  if(NID>1024)console.warn('many objects on the map:',NID);
  const fv=new Float32Array(V),vB=gl.createVertexArray(),strided=(data,parts)=>{gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW);const st=parts.reduce((a,p)=>a+p[1],0)*4;let o=0;for(const[l,n,div]of parts){gl.enableVertexAttribArray(l);gl.vertexAttribPointer(l,n,gl.FLOAT,false,st,o);if(div)gl.vertexAttribDivisor(l,1);o+=n*4}};
  gl.bindVertexArray(vB);strided(fv,[[0,4],[1,4],[2,2]]);const nB=V.length/10;
  const vL2=gl.createVertexArray();gl.bindVertexArray(vL2);strided(new Float32Array(LF),[[0,4,1],[1,3,1],[2,3,1],[3,3,1]]);const nLf=LF.length/13;
  const vF=gl.createVertexArray();gl.bindVertexArray(vF);strided(new Float32Array(FR),[[0,4],[1,3],[2,3],[3,2]]);const nF=FR.length/12;const vTf=gl.createVertexArray();gl.bindVertexArray(vTf);strided(new Float32Array(TF),[[0,4,1],[1,2,1],[2,3,1]]);const nTf=TF.length/9;gl.bindVertexArray(null);

  const VB=`layout(location=0)in vec4 a;layout(location=1)in vec4 n;layout(location=2)in vec2 t;out vec3 p,N;out vec2 uv;out float ry;flat out int m,id;void main(){int mi=int(n.w+.5);m=mi%32;id=mi/32;vec2 vb=vis(id);p=vec3(a.x,(a.w+vb.y)*uEx+a.y*vb.x,a.z);if(vb.x<.004)p=vec3(0,-999,0);N=n.xyz;uv=t;ry=a.y;`;
  const fA=P.obj.find(o=>o.s==='amphitheater'),fc2=(fA?wld(frame(fA.p,fA.a),0,FO.c):[0,0]).map(v=>v.toFixed(3)).join();
  const pB=prog(VB+`gl_Position=uVP*vec4(p,1);}`,`in vec3 p,N;in vec2 uv;in float ry;flat in int m,id;out vec4 o;uniform int uSelId;uniform sampler2DArray tA;
  float st(vec2 q){return vn(q)*.6+vn(q*2.3)*.4;}
  const vec2 FC=vec2(${fc2});
  vec2 vor(vec2 q){vec2 iq=floor(q);float d1=9.,d2=9.,k=0.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 g=vec2(x,y),h=vec2(h21(iq+g),h21(iq+g+17.));float d=length(g+h*.8+.1-fract(q));if(d<d1){d2=d1;d1=d;k=h.x;}else d2=min(d2,d);}return vec2(d2-d1,k);}
  void main(){vec3 V=normalize(uEye-p),n=normalize(N);if(dot(n,V)<0.)n=-n;float dist=length(uEye-p),nf=1.-smoothstep(12.,70.,dist);vec3 c=vec3(.4),em=vec3(0);float glz=0.,al=1.;
    if(m==0){float k=floor(uv.x/.18);float g=fract(uv.x/.18);c=mix(vec3(.30,.165,.085),vec3(.42,.25,.135),h21(vec2(k,3.)))*(.78+.32*vn(vec2(uv.x*30.+k*7.,uv.y*1.4)));c*=mix(1.,.45,(1.-smoothstep(.0,.09,min(g,1.-g)))*nf);}
    else if(m==1){float g=abs(fract(uv.x/.42)-.5)*2.;c=vec3(.105,.115,.115)*(.9+.2*vn(uv*.8));c*=mix(1.,.62+.75*smoothstep(.80,.97,g),nf);glz=.35;}
    else if(m==2){vec2 q=uv+.04*vec2(vn(uv*3.),vn(uv*3.+7.));float r=floor(q.y/.32);float w=.55+.35*h21(vec2(r,1.));vec2 f=vec2(fract(q.x/w+h21(vec2(r,9.))),fract(q.y/.32));float id=h21(vec2(floor(q.x/w+h21(vec2(r,9.))),r));c=mix(vec3(.50,.40,.27),vec3(.68,.57,.41),id)*(.72+.4*st(uv*7.));float jn=min(min(f.x,1.-f.x)*w,min(f.y,1.-f.y)*.32);c*=mix(1.,.5,(1.-smoothstep(.008,.03,jn))*nf);}
    else if(m==3){c=vec3(.66,.52,.37)*(.86+.22*st(uv*2.2));}
    else if(m==4){vec3 r=reflect(-V,n);c=mix(vec3(.30,.38,.34),vec3(.62,.78,.88),.25+.75*pow(1.-abs(dot(n,V)),2.))+.25*max(r.y,0.);al=.42;}
    else if(m==6){float a0=vn(p.xz/1.7+ry),b0=texture(tA,vec3(mat2(.8,.6,-.6,.8)*p.xz*1.3,2.)).g*.8+texture(tA,vec3(p.zx*2.6,3.)).g*.7;c=mix(vec3(.13,.185,.045),vec3(.23,.255,.075),a0)*(.7+.65*b0);}
    else if(m==15||m==18){vec2 q=uv+.04*vec2(vn(uv*3.),vn(uv*3.+7.));float r=floor(q.y/.27);float w=.38+.3*h21(vec2(r,1.));vec2 f=vec2(fract(q.x/w+h21(vec2(r,9.))),fract(q.y/.27));float id=h21(vec2(floor(q.x/w+h21(vec2(r,9.))),r));c=mix(vec3(.56,.44,.29),vec3(.76,.64,.46),id)*(.72+.4*st(uv*7.));float jn=min(min(f.x,1.-f.x)*w,min(f.y,1.-f.y)*.27);c*=mix(1.,.55,(1.-smoothstep(.006,.028,jn))*nf);
      float lx=m==15?abs(uv.x)-3.55:abs(fract(uv.x/2.4)-.5)*2.4;float lg=m==15?exp(-lx*lx*2.2)*exp(-pow(max(2.55-ry,0.),1.4)*1.1)*step(ry,2.62):exp(-lx*lx*3.)*exp(-ry*1.5);em=c*vec3(3.6,1.9,.72)*lg;if(m==15&&abs(lx)<.07&&abs(ry-2.6)<.09){o=vec4(1.,.86,.62,1);return;}}
    else if(m==16){vec3 r=reflect(-V,n);float gx=abs(fract(uv.x/1.02)-.5)*2.;vec2 rm=uv+vec2(dot(V,vec3(n.z,0,-n.x)),-V.y)*1.1;float sh2=.45+.55*h21(floor(rm*vec2(.9,1.4)));vec3 room=mix(vec3(.20,.10,.045),vec3(.95,.56,.25),smoothstep(-.3,2.4,ry)*sh2);room+=vec3(1.6,1.,.5)*exp(-20.*dot(fract(rm*vec2(.5,.45))-vec2(.5,.8),fract(rm*vec2(.5,.45))-vec2(.5,.8)));c=mix(room,vec3(.38,.50,.62),.10+.55*pow(1.-max(dot(n,V),0.),3.));float fr=max(smoothstep(.90,.93,gx),step(ry,.12));c=mix(c,vec3(.16,.09,.045),fr*nf);glz=1.;}
    else if(m==17||m==20){vec2 q=m==17?p.xz/vec2(.62,.42):p.xz/vec2(.8,.8);q.x+=.5*mod(floor(q.y),2.);vec2 f=fract(q);float id=h21(floor(q));c=(m==17?mix(vec3(.46,.35,.235),vec3(.62,.49,.35),id):mix(vec3(.64,.55,.42),vec3(.76,.67,.53),id))*(.82+.3*st(p.xz*5.));float jn=min(min(f.x,1.-f.x),min(f.y,1.-f.y));c*=mix(1.,.62,(1.-smoothstep(.015,.06,jn))*nf);}
    else if(m==19){float seg=uv.x/3.3,k=mod(floor(seg),6.),bd=min(fract(seg),1.-fract(seg))*3.3;vec2 q=vec2(uv.x,uv.y);float sc=k<1.?1.5:k<3.&&k>1.?14.:k<4.?8.:k<5.?4.6:11.;vec2 iq=floor(q*sc);float d1=9.,d2=9.,id=0.;for(int y=-1;y<2;y++)for(int x=-1;x<2;x++){vec2 g=vec2(x,y),h=vec2(h21(iq+g),h21(iq+g+17.));float d=length(g+h*.8+.1-fract(q*sc));if(d<d1){d2=d1;d1=d;id=h.x;}else d2=min(d2,d);}float e1=smoothstep(.02,.16,d2-d1),dome=1.-d1*d1*.9;
      if(k<1.)c=mix(vec3(.30,.25,.18),mix(vec3(.62,.55,.44),vec3(.76,.69,.57),id),e1);else if(k<2.)c=mix(vec3(.62,.44,.25),vec3(.76,.57,.35),.5+.5*sin(uv.x*17.+2.*vn(uv*2.)))*(.9+.2*vn(uv*30.));else if(k<3.)c=mix(vec3(.35),vec3(.66,.64,.60),id)*e1*dome;else if(k<4.)c=mix(vec3(.17,.18,.20),vec3(.46,.46,.45),id)*mix(.35,1.,e1)*dome;else if(k<5.)c=mix(vec3(.38,.34,.29),vec3(.66,.61,.53),id)*mix(.3,1.,e1)*dome;else c=mix(vec3(.16,.075,.035),vec3(.36,.19,.095),id)*mix(.5,1.,e1);
      c=mix(vec3(.60,.52,.41),c,smoothstep(.05,.09,bd));}
    else if(m==21){c=vec3(.10,.42,.45);}
    else if(m==22){c=vec3(.86,.80,.69)*(.92+.1*vn(uv*9.));em=vec3(.16,.14,.11);}
    else if(m==23){c=vec3(.075,.05,.033)*(.7+.6*vn(p.xz*9.));}
    else if(m==24){c=vec3(.62,.55,.45)*(.85+.3*vn(p.xz*3.));}
    else if(m==26||m==30){vec2 v=vor(p.xz*(m==26?1.55:2.1));c=mix(vec3(.105,.070,.050),vec3(.215,.148,.105),v.y)*(.75+.45*st(p.xz*4.));c*=mix(1.,.42,(1.-smoothstep(.02,.12,v.x))*nf);if(m==30)c=mix(c*.75,vec3(.20,.20,.07),smoothstep(.55,.8,vn(p.xz*.9))*.55);}
    else if(m==25||m==27||m==28){vec2 fc=p.xz-FC;float fr=length(fc);vec2 q=vec2(uv.x>500.?uv.x:fr>4.2&&abs(dot(fc/fr,n.xz))>.6?atan(fc.x,fc.y)*7.:dot(p.xz,normalize(vec2(-n.z,n.x)+1e-4)),ry);if(abs(n.y)>.7)q=p.xz;float e0=st(q*vec2(1.6,3.)),e1=st(q*vec2(1.6,3.)+vec2(.15,0))-e0,e2=st(q*vec2(1.6,3.)+vec2(0,.15))-e0;vec3 tg=normalize(vec3(-n.z,0,n.x)+1e-4);n=normalize(n+(tg*-e1+vec3(0,1,0)*-e2)*2.2*nf);
      q.y+=.10*vn(q*vec2(.7,1.4))+.035*vn(q*6.);float ch=m==28?.34:.145,r=floor(q.y/ch),w=.35+1.1*h21(vec2(r,1.));vec2 f=vec2(fract(q.x/w+h21(vec2(r,9.))+.08*vn(q*9.)),fract(q.y/ch));float k=h21(vec2(floor(q.x/w+h21(vec2(r,9.))),r));c=mix(vec3(.060,.038,.027),vec3(.185,.112,.072),k*.28+.72*vn(vec2(q.x*.5,q.y*5.)))*(.45+.95*e0);c=mix(c,vec3(.27,.135,.06),smoothstep(.55,.85,vn(q*vec2(.7,1.6)+3.))*.30);float jh=min(f.y,1.-f.y)*ch,jv=min(f.x,1.-f.x)*w;c*=mix(1.,.38,(1.-smoothstep(.004,.032,jh))*nf);c*=mix(.78,.62,(1.-smoothstep(.004,.022,jv))*nf);if(m==28)c*=1.25;
      if(m==27){float dd=max(uv.x,0.);em=c*vec3(13.,5.2,1.2)*exp(-pow((ry-2.95)*1.05,2.))*exp(-uv.x*uv.x*.28)*(uMood.w>0.?1.3:.85);}}
    else if(m==29){o=vec4(1.,.80,.45,1);return;}
    else if(m==5){c=vec3(.42,.39,.34)*(.8+.3*st(p.xz*3.));}
    else if(m==7){vec3 r=reflect(-V,normalize(vec3(.05*(vn(p.xz*5.+uT*.8)-.5),1.,.05*(vn(p.xz*5.+9.-uT*.7)-.5))));c=mix(mix(vec3(.01,.20,.24),vec3(.06,.42,.45),smoothstep(.45,.75,vn(p.xz*3.+vn(p.xz*5.+uT*.5)))*.6),vec3(.40,.62,.82),.10+.7*pow(1.-max(dot(V,vec3(0,1,0)),0.),3.));c+=vec3(1.,.85,.6)*pow(max(dot(r,uSun),0.),250.)*3.;o=vec4(tone(fog(c,p)),1);return;}
    else if(m==8){vec3 r=reflect(-V,n);c=mix(vec3(.035,.045,.05),vec3(.42,.58,.72),.12+.6*pow(1.-max(dot(n,V),0.),2.)*smoothstep(-.1,.3,r.y));vec2 f=abs(fract(uv/vec2(1.05,1.2))-.5)*2.;c=mix(c,vec3(.10,.065,.04),smoothstep(.93,.955,max(f.x,f.y))*nf);glz=1.;}
    else if(m==9){if(ry>.3){c=vec3(.10,.07,.045);}else{float e=vn(p.xz*9.+uT*.4);c=mix(vec3(.04),vec3(3.,.75,.12),smoothstep(.45,.8,e));o=vec4(tone(c*mix(vec3(1),.8/uMood.rgb,uMood.w)),1);return;}}
    else if(m==10){vec2 w2=vec2(p.x*.9+p.z,ry);float e0=st(w2*1.1),ex2=st(w2*1.1+vec2(.12,0))-e0,ey=st(w2*1.1+vec2(0,.12))-e0;n=normalize(n+vec3(-uSun.z,0,uSun.x)*ex2*3.2+vec3(0,1,0)*ey*3.2);float s=st(vec2(p.x+p.z,ry*1.)*.9),b=vn(vec2(ry*3.2+s*2.,1.7));c=mix(vec3(.40,.29,.19),vec3(.64,.50,.34),b)*(.55+.55*st(vec2(p.x-p.z,ry*2.)*2.4)+.12*h21(floor(p.xz*20.)));}
    else if(m==11){float g=fract(uv.y/.145),k=floor(uv.y/.145);c=mix(vec3(.36,.235,.14),vec3(.46,.32,.20),h21(vec2(k,5.)))*(.82+.3*vn(vec2(uv.x*1.3,uv.y*26.)));c*=mix(1.,.4,(1.-smoothstep(0.,.08,min(g,1.-g)))*nf);}
    else if(m==12){c=vec3(.17,.125,.085)*(.6+.8*vn(vec2(uv.x*22.,uv.y*3.)));}
    else if(m==13){c=mix(vec3(.62,.20,.12),vec3(.78,.62,.40),step(.5,fract(uv.y*3.5)))*(.9+.2*vn(uv*20.));}
    else if(m==14){c=mix(vec3(.07,.15,.035),vec3(.17,.27,.07),vn(p.xz*9.+ry*7.))*(.6+1.2*clamp(ry,0.,.5));}
    if(uMood.w>0.){em*=mix(vec3(1),.5/uMood.rgb,uMood.w);if(m==8||m==16){vec2 f=m==8?abs(fract(uv/vec2(1.05,1.2))-.5)*2.:vec2(abs(fract(uv.x/1.02)-.5)*2.,0.);em+=glow(vec3(.80,.40,.135)*(.22+.5*vn(uv*vec2(.7,.9)+float(id)*3.)*smoothstep(-.4,2.2,uv.y)))*(1.-smoothstep(.9,.95,max(f.x,f.y)));}if(m==4)em+=glow(vec3(.55,.42,.2)*.35);}
    float ndl=max(dot(n,uSun),0.),s=ndl>0.?shade(p+n*.06):0.;vec3 L=SUNC*ndl*s*.62+AMB*(.44+.36*n.y)*(.7+.3*smoothstep(0.,1.2,ry))+vec3(.20,.15,.08)*(.5-.5*n.y);
    vec3 h=normalize(uSun+V);if(uMood.w>0.)L+=lamp(p.xz)*.55*exp(-max(ry-2.,0.)*.35);c*=mix(L,vec3(1),glz>.9?.8:0.);c+=glz*SUNC*.16*pow(max(dot(n,h),0.),60.)*s;c+=em;if(id==uSelId)c+=glow(vec3(.30,.13,.02)*(.35+.65*pow(1.-abs(dot(n,V)),1.5)));o=vec4(tone(fog(c,p)),al);}`);
  const IDF=`flat in int id;out vec4 o;void main(){o=vec4(float(id&255)/255.,float(id>>8)/255.,1,1);}`,pBp=prog(VB+`gl_Position=uVP*vec4(p,1);if(m==24)gl_Position=vec4(2,2,2,1);}`,IDF);
  const pBs=prog(VB+`gl_Position=uSM*vec4(p,1);if(m==4||vb.x<.004)gl_Position=vec4(2,2,2,1);}`,`void main(){}`);
  const VLf=`layout(location=0)in vec4 a;layout(location=1)in vec3 b;layout(location=2)in vec3 c;layout(location=3)in vec3 n;uniform vec3 uR,uUp;out vec2 uv;out vec3 p,C,N;flat out vec3 K;flat out int id;void main(){vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1),q=k-.5;int ci=int(b.y+.5);id=ci/32;vec2 vb=vis(id);float r=b.z+sin(uT*1.3+a.x)*.05;q=mat2(cos(r),sin(r),-sin(r),cos(r))*q;vec3 q0=vec3(a.x,vb.y*uEx+a.y*vb.x,a.z);p=q0+(uR*q.x+uUp*q.y)*b.x*1.5*vb.x*smoothstep(1.2,3.,distance(uEye,q0));if(vb.x<.004)p=vec3(0,-999,0);uv=k;K=vec3(max(.45,b.x*1.5/1.7),float(ci%32),fract(a.x*3.7+a.y)*9.);C=c;N=n;`;
  const pLf=prog(VLf+`gl_Position=uVP*vec4(p,1);}`,`in vec2 uv;in vec3 p,C,N;flat in vec3 K;out vec4 o;uniform sampler2DArray tF;void main(){vec2 q=uv-.5;float an=atan(q.y,q.x),ed=.40+.10*sin(an*5.+K.z)+.05*sin(an*11.+K.z*3.);vec4 t=texture(tF,vec3(uv*K.x+K.z,K.y),-.4);t.a*=smoothstep(ed,ed-.10,length(q));float a=clamp((t.a-.45)/max(fwidth(t.a),.15)+.5,0.,1.);if(a<.06)discard;float g=t.r*t.r*1.7;vec3 V=normalize(uEye-p);float d=clamp(dot(N,uSun)*.6+.42,0.,1.),s=shade(p+N*.35);vec3 c=C*g*(SUNC*.72*d*(.18+.82*s)+AMB*.72*(.65+.35*N.y));c+=C*vec3(1.25,1.2,.5)*g*pow(max(dot(-V,uSun),0.),3.)*.9*s;o=vec4(tone(fog(c,p)),a);}`);
  const pLs=prog(VLf+`gl_Position=uSM*vec4(p,1);}`,`in vec2 uv;flat in vec3 K;uniform sampler2DArray tF;void main(){vec2 q=uv-.5;float an=atan(q.y,q.x),ed=.40+.10*sin(an*5.+K.z)+.05*sin(an*11.+K.z*3.);vec4 t=texture(tF,vec3(uv*K.x+K.z,K.y));t.a*=smoothstep(ed,ed-.10,length(q));if(t.a<.5)discard;}`);
  const VF=`layout(location=0)in vec4 a;layout(location=1)in vec3 n;layout(location=2)in vec3 c;layout(location=3)in vec2 t;out vec2 uv;out vec3 p,C,N;flat out int id;void main(){id=int(floor(t.x*.5+.0001));vec2 vb=vis(id);p=vec3(a.x,vb.y*uEx+a.y*vb.x,a.z);if(vb.x<.004)p=vec3(0,-999,0);uv=vec2(t.x-float(id)*2.,t.y);C=c;N=n;`;
  const pF=prog(VF+`gl_Position=uVP*vec4(p,1);}`,`in vec2 uv;in vec3 p,C,N;out vec4 o;uniform sampler2D tL;void main(){vec4 t=texture(tL,uv,-.5);float a=clamp((t.a-.45)/max(fwidth(t.a),.15)+.5,0.,1.);if(a<.06)discard;float g=t.r*t.r*1.7,d=abs(dot(normalize(N),uSun)),s=shade(p+vec3(0,.12,0));vec3 c=C*g*(SUNC*.62*(.25+.75*d)*s+AMB*.8);o=vec4(tone(fog(c,p)),a);}`);
  const pFs=prog(VF+`gl_Position=uSM*vec4(p,1);}`,`in vec2 uv;uniform sampler2D tL;void main(){if(texture(tL,uv).a<.5)discard;}`);

  const pLp=prog(VLf+`gl_Position=uVP*vec4(p,1);}`,IDF),pFp=prog(VF+`gl_Position=uVP*vec4(p,1);}`,IDF);
  const pTf=prog(`layout(location=0)in vec4 a;layout(location=1)in vec2 b;layout(location=2)in vec3 c;uniform vec3 uR;uniform float uTilt;out vec2 uv;out vec3 p,C;flat out float L,sh;void main(){vec2 k=vec2(gl_VertexID&1,gl_VertexID>>1);int ci=int(b.y+.5);vec2 vb=vis(ci/32);vec3 q=vec3(a.x,vb.y*uEx+a.y*vb.x,a.z);float d=length(q-uEye),h=b.x*1.25*vb.x*smoothstep(.5,1.4,d)*(1.+.5*smoothstep(40.,160.,d)),an=(h21(a.xz)-.5)*1.2;vec2 rt=normalize(uR.xz);rt=mat2(cos(an),sin(an),-sin(an),cos(an))*rt;vec2 f=vec2(rt.y,-rt.x);float w=(sin(uT*1.6+a.x*.6+a.z*.3))*.05*h*k.y;p=q;p.xz+=rt*((k.x-.5)*h*1.15+w)+f*k.y*h*uTilt;p.y+=k.y*h*sqrt(1.-uTilt*uTilt*.8);uv=vec2(h21(a.zx)>.5?k.x:1.-k.x,1.-k.y);L=float(ci%32);C=c*(.75+.45*h21(a.xz+3.));sh=shade(q+vec3(0,.25,0));gl_Position=vb.x<.004?vec4(2,2,2,1):uVP*vec4(p,1);}`,
  `in vec2 uv;in vec3 p,C;flat in float L,sh;out vec4 o;uniform sampler2DArray tU;void main(){vec4 t=texture(tU,vec3(uv,L),-.6);float a=clamp((t.a-.42)/max(fwidth(t.a),.15)+.5,0.,1.);if(a<.06)discard;vec3 c=pow(t.rgb,vec3(2.2))*C*mix(1.45,1.3,step(1.5,L))*mix(.5,1.15,1.-uv.y);c*=mix(vec3(.30,.36,.45),vec3(1.12,1.02,.86),sh);o=vec4(tone(fog(c,p)),a);}`);

  // Utility poles by the road and the transmission line (positions approximate)
  const ln=[],tri=[];const box=(x,y0,y1,z,r)=>{for(let i=0;i<5;i++){const a=i*1.2566,b=a+1.2566,A=[x+Math.cos(a)*r,z+Math.sin(a)*r],B=[x+Math.cos(b)*r,z+Math.sin(b)*r];tri.push(A[0],y0,A[1],0,B[0],y0,B[1],0,A[0],y1,A[1],1,B[0],y0,B[1],0,B[0],y1,B[1],1,A[0],y1,A[1],1)}};
  const seg=(a,b)=>ln.push(...a,1,...b,1),wire=(a,b,s)=>{let q=a;for(let i=1;i<=12;i++){const t=i/12,n=a.map((v,k)=>v+(b[k]-v)*t);n[1]-=s*4*t*(1-t);seg(q,n);q=n}};
  const rd=[[1420,160],[1360,265],[1310,400],[1287,500],[1295,580],[1315,680],[1345,789]].map(p=>[p[0]/X-9,p[1]/X]);let prev=null,acc=0;
  for(let i=0;i<rd.length-1;i++){const[a,b]=[rd[i],rd[i+1]],l=Math.hypot(b[0]-a[0],b[1]-a[1]);for(;acc<l;acc+=72){const t=acc/l,x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t,y=H0(x,z);box(x,y-.3,y+10.5,z,.15);const top=[x,y+10.2,z];if(prev)wire(prev,top,.9);prev=top}acc-=l}
  const lat=(x,z,y,h)=>{const s=4.2,P=(k,u,sg)=>[x+k*s*(1-u*.82),y+h*u,z+sg*s*(1-u*.82)];for(const k of[-1,1])for(const g of[-1,1]){seg(P(k,0,g),P(k,1,g));for(let i=0;i<6;i++){seg(P(k,i/6,g),P(-k,(i+1)/6,g));seg(P(k,i/6,g),P(k,(i+1)/6,-g))}}for(const u of[.72,.86,.98])seg([x-3,y+h*u,z+8],[x+3,y+h*u,z-8])};
  let pv=null;for(let i=-4;i<8;i++){const x=33.7+i*262,z=503+i*76,y=x>0&&x<W&&z<H?H0(x,z):4.6;lat(x,z,y,36);if(pv)for(const[u,o]of[[.72,7],[.72,-7],[.86,7],[.86,-7]])wire([pv[0],pv[1]+36*u,pv[2]+o],[x,y+36*u,z+o],7);pv=[x,y,z]}
  const vL=vao([[0,4,new Float32Array(ln)]]),vP=vao([[0,4,new Float32Array(tri)]]);
  const pL=prog(`layout(location=0)in vec4 a;out vec3 p;void main(){float b=clamp(a.y,0.,9.);p=vec3(a.x,a.y+b*0.+(uEx-1.)*4.,a.z);gl_Position=uVP*vec4(p,1);}`,`in vec3 p;out vec4 o;uniform vec4 uK2;void main(){o=vec4(tone(fog(uK2.rgb,p)),uK2.a);}`);


  // shadow map
  const SR=2048,fb=gl.createFramebuffer(),dt=gl.createTexture();gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,dt);gl.texStorage2D(gl.TEXTURE_2D,1,gl.DEPTH_COMPONENT24,SR,SR);for(const p of[gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_COMPARE_MODE,gl.COMPARE_REF_TO_TEXTURE);for(const p of[gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.TEXTURE_2D,dt,0);gl.drawBuffers([gl.NONE]);gl.readBuffer(gl.NONE);gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  const LR=norm(cross([0,1,0],SUN)),LU=cross(SUN,LR);
  const smat=(c,r)=>{const q=2*r/SR,a=Math.round(dot(c,LR)/q)*q,b=Math.round(dot(c,LU)/q)*q,d=dot(c,SUN),D2=r+130;return new Float32Array([LR[0]/r,LU[0]/r,-SUN[0]/D2,0,LR[1]/r,LU[1]/r,-SUN[1]/D2,0,LR[2]/r,LU[2]/r,-SUN[2]/D2,0,-a/r,-b/r,d/D2,1])};

    // ---------- state shared with the page UI ----------
  const mood={sun:[...SUN],SC:[3.05,2.6,1.95],AC:[.52,.63,.80],HC:[.47,.66,.77],g:[1,1,1],n:0};
  const state={phase:3,doneOnly:false,night:false,layers:{zones:false,objects:true,paths:true,run:true,trees:true,nets:false,labels:true,relief:false}};
  const S2W=(X,Z)=>[O[0]+E[0]*X-N0[0]*Z,O[1]+E[1]*X-N0[1]*Z], W2S=(x,z)=>{const a=x-O[0],b=z-O[1];return[a*E[0]+b*E[1],-(a*N0[0]+b*N0[1])]};
  const D2S=v=>[v[0]*E[0]+v[2]*E[1],v[1],-(v[0]*N0[0]+v[2]*N0[1])], S2D=v=>[E[0]*v[0]-N0[0]*v[2],v[1],E[1]*v[0]-N0[1]*v[2]];
  class V3{constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z}set(x,y,z){this.x=x;this.y=y;this.z=z;return this}clone(){return new V3(this.x,this.y,this.z)}distanceTo(p){return Math.hypot(this.x-p.x,this.y-p.y,this.z-p.z)}}
  let CW=1,CH=1;const cam={e:[0,0,0],yaw:0,pit:0},orb={t:[W*.5,4,H*.5],d:600,yaw:-.6,pit:.46};let mode='orbit',fly=null,dirty=true,goal=null,ex=1,zone=0,frameHook=null,dead=false;const fov=50;
  const touch=matchMedia('(pointer:coarse)').matches,request=()=>{dirty=true};
  const deck=(x,z)=>{let y=0;for(const q of floors)if(want[q.id]>0)y=Math.max(y,q.f(x,z));return y},gnd=(x,z)=>hAt(x,z)*ex+deck(x,z);
  const eyeH=e=>gnd(e[0],e[2])+1.68, orbCam=o=>{const c=Math.cos(o.pit);return{e:[o.t[0]-Math.sin(o.yaw)*c*o.d,o.t[1]+Math.sin(o.pit)*o.d,o.t[2]+Math.cos(o.yaw)*c*o.d],yaw:o.yaw,pit:-o.pit}};
  // position used for labels, focus and the selection ring: rooms inside a ring sit in its wall
  const LP=o=>{const B=byId.bath_ring,G=byId.homes_ring;if(B){const F=frame(B.p);if(/^bath_b/.test(o.id)){const[e,n]=loc(F,...o.p),r=Math.hypot(e,n);return wld(F,e/r*9.9,n/r*9.9)}if(o.id==='bath_pool')return wld(F,-1.4,-5.3);if(o.id==='bath_plunge')return wld(F,5.4,-4.9);if(o.id==='bath_fire')return wld(F,.2,5)}
    if(G&&/^home_h/.test(o.id)){const F=frame(G.p),[e,n]=loc(F,...o.p),r=Math.hypot(e,n);return wld(F,e/r*16.5,n/r*16.5)}return o.p};
  const ringOf=id=>/^bath_(b\d|pool|plunge|fire)/.test(id)?byId.bath_ring:/^home_h/.test(id)?byId.homes_ring:null;
  const sizeOf=o=>Math.max(o.w||0,o.l||0,(o.r||0)*2,2);

  // ---------- filters: phase, "built only", layers ----------
  // At phase 0 ("now") the map shows the land as it is, so things that are only planned stay hidden.
  const okItem=o=>Number(o.phase)<=state.phase&&(!state.doneOnly||o.status==='done')&&(state.phase>0||o.status!=='planned');
  const cur=new Float32Array(NID),want=new Float32Array(NID);let visMoving=true,sig='',fresh=true;
  const visTex=()=>{const a=new Float32Array(NID*2);for(let i=0;i<NID;i++){a[i*2]=cur[i];a[i*2+1]=i===FENCE?0:baseF[i]*(1-kP)+baseT[i]*kP}gl.activeTexture(gl.TEXTURE10);gl.bindTexture(gl.TEXTURE_2D,tVis);gl.texImage2D(gl.TEXTURE_2D,0,gl.RG32F,NID,1,0,gl.RG,gl.FLOAT,a)};
  function applyFilters(){
    data.objects.forEach((o,i)=>{const pl=o.category==='plant';want[i]=okItem(o)&&state.layers[pl?'trees':'objects']!==false?1:0});
    data.objects.forEach((o,i)=>{const r=ringOf(o.id);if(r&&!want[r.i])want[i]=0});
    want[FENCE]=state.phase>=1&&!state.doneOnly&&state.layers.objects!==false?1:0;
    const on=id=>byId[id]&&want[byId[id].i]>0, paths=data.paths.filter(p=>okItem(p)&&state.layers[p.type==='trail'?'run':p.type==='utility'?'nets':p.type==='hedge'?'trees':'paths']!==false);
    const s=P.obj.filter(o=>want[o.i]).map(o=>o.id).join()+'|'+paths.map(p=>p.id).join();
    if(s!==sig){sig=s;paint(on,paths);setGround(on);kP=fresh||calm?1:0}
    if(fresh||calm){cur.set(want);fresh=false}
    visMoving=true;lamps();request()}
  const lampA=new Float32Array(40);let lampN=0;
  function lamps(){lampN=0;for(const[id,r,k]of[['gate',9,.9],['bath_ring',9,1.1],['homes_ring',13,.9],['pavilion',8,1.1],['hangar',17,.7],['greenhouse',10,.7],['tech',5,.8],['amphitheater',9,.9],['hammock_court',6,.6]]){const o=byId[id];if(o&&want[o.i]){lampA.set([o.p[0],o.p[1],r,k],lampN*4);lampN++}}}

  // ---------- sun, night ----------
  function setSun(d){SUN[0]=d[0];SUN[1]=d[1];SUN[2]=d[2];const r=norm(cross([0,1,0],SUN)),u=cross(SUN,r);for(let i=0;i<3;i++){LR[i]=r[i];LU[i]=u[i]}}
  function setNight(on){state.night=on;setSun(mood.sun);mood.n=on?1:0;mood.g=on?[.105,.145,.27]:[1,1,1];mood.SC=[3.05,2.6,1.95];request()}
  const sunStudy={on:false,day:'summer',minutes:480};
  function sunDir(az,alt){const a=(az-GRID_TO_TRUE)*Math.PI/180,e=alt*Math.PI/180;return new V3(Math.sin(a)*Math.cos(e),Math.sin(e),-Math.cos(a)*Math.cos(e))}
  // Shade on the arena: the amphitheatre mesh is turned into a height grid once, then rays are marched over it
  const amph=P.obj.find(o=>o.s==='amphitheater');let AG=null;
  const amC=amph&&wld(frame(amph.p,amph.a),0,FO.c);
  function amphGrid(){const R=amph.r*1.6,c=.35,n=Math.ceil(2*R/c),g=new Float32Array(n*n);for(let k=0;k<V.length;k+=30){if(Math.round(V[k+7])>>5!==amph.i)continue;const q=[0,10,20].map(j=>[V[k+j]-amC[0]+R,V[k+j+1],V[k+j+2]-amC[1]+R]),m=Math.max(1,Math.ceil(Math.max(...[0,1,2].map(i=>Math.hypot(q[i][0]-q[(i+1)%3][0],q[i][2]-q[(i+1)%3][2])))/c*1.5));
      for(let i=0;i<=m;i++)for(let j=0;j<=m-i;j++){const a=i/m,b=j/m,w=1-a-b,x=(q[0][0]*w+q[1][0]*a+q[2][0]*b)/c|0,z=(q[0][2]*w+q[1][2]*a+q[2][2]*b)/c|0,y=q[0][1]*w+q[1][1]*a+q[2][1]*b;if(x>=0&&z>=0&&x<n&&z<n&&y>g[z*n+x])g[z*n+x]=y}}
    return AG={R,c,n,g}}
  function arenaShade(d){if(!amph)return null;const{R,c,n,g}=AG||amphGrid(),w=S2D([d.x,d.y,d.z]),Ra=4.3,h=Math.hypot(w[0],w[2])||1e-6,st=c*.8/h;let k=0,s=0;for(let x=-Ra;x<=Ra;x+=1)for(let z=-Ra;z<=Ra;z+=1){if(x*x+z*z>Ra*Ra)continue;k++;for(let t=st;;t+=st){const y=FO.y+.6+w[1]*t,i=(x+w[0]*t+R)/c|0,j=(z+w[2]*t+R)/c|0;if(y>15||i<0||j<0||i>=n||j>=n)break;if(g[j*n+i]>y){s++;break}}}return k?s/k:null}
  function setSunStudy(o){Object.assign(sunStudy,o);if(!sunStudy.on){setNight(state.night);return null}
    const s=sunAt(sunStudy.day,sunStudy.minutes),up=s.alt>0,d=sunDir(s.az,Math.max(3,s.alt));setSun(S2D([d.x,d.y,d.z]));const w=clamp(s.alt/28,0,1),k=.45+.55*w;
    mood.n=up?0:1;mood.g=up?[k,k*(.82+.18*w),k*(.66+.34*w)]:[.12,.16,.28];request();return{az:s.az,alt:s.alt,shade:up?arenaShade(sunDir(s.az,s.alt)):1}}
  function amphDayStats(day='summer'){if(!amph)return null;let sum=0,cnt=0,hot=0,hn=0,open=null;const spans=[];for(let m=240;m<=1320;m+=10){const s=sunAt(day,m);if(s.alt<=0){if(open!=null){spans.push([open,m]);open=null}continue}const f=arenaShade(sunDir(s.az,s.alt));sum+=f;cnt++;if(m>=660&&m<=1020){hot+=f;hn++}if(f>=.5){if(open==null)open=m}else if(open!=null){spans.push([open,m]);open=null}}if(open!=null)spans.push([open,1320]);return{avg:cnt?sum/cnt:0,hot:hn?hot/hn:0,spans}}

  // ---------- camera moves ----------
  function glide(t,ms=900,done){let y0=cam.yaw;while(y0-t.yaw>Math.PI)y0-=2*Math.PI;while(t.yaw-y0>Math.PI)y0+=2*Math.PI;fly={t0:performance.now(),a:{e:[...cam.e],yaw:y0,pit:cam.pit},b:t,ms:calm?1:ms,done};goal=null;request()}
  function look(o,ms){Object.assign(orb,o);orb.yaw=Math.atan2(Math.sin(orb.yaw),Math.cos(orb.yaw));glide(orbCam(orb),ms)}
  function flyTo(p,t,ms=700){const v=S2D([p.x-t.x,p.y-t.y,p.z-t.z]),d=Math.hypot(...v)||1,w=S2W(t.x,t.z);look({t:[w[0],hAt(...w)*ex,w[1]],d,yaw:Math.atan2(-v[0],v[2]),pit:clamp(Math.asin(v[1]/d),.05,1.52)},ms)}
  const tallScreen=()=>CW<CH;
  function viewOf(name){const p=tallScreen(),C=[W*.525,H*.54];return name==='top'?{t:[W*.5,4,H*.51],d:p?800:Math.max(560,790*1.6/Math.max(.9,CW/CH)*.72),yaw:p?-Math.PI/2+T0:T0,pit:1.52}:{t:[C[0]+(p?20:22),4,C[1]+(p?-8:22)],d:p?760:500,yaw:p?-1.5:-.62,pit:p?.5:.46}}
  function setView(name){mode='orbit';look(viewOf(name),1100)}
  function focusObject(id){const o=byId[id];if(!o)return false;const q=LP(o),s=Math.max(8,sizeOf(o)),r=ringOf(id);let yaw=orb.yaw;if(r){yaw=Math.atan2(q[0]-r.p[0],-(q[1]-r.p[1]))}
    if(o.s==='amphitheater'){look({t:[...amC.slice(0,1),hAt(...q)*ex+4.6,amC[1]],d:CW<CH?30:26,yaw:T0+(o.a-30)*Math.PI/180,pit:.43},1000);return true}look({t:[q[0],hAt(...q)*ex+1,q[1]],d:/^home_h/.test(id)?13:clamp(s*2.6,r?21:26,150),yaw,pit:/^home_h/.test(id)?.17:r?.62:.5},1000);return true}
  function northOrbit(){look({yaw:T0},600)}

  // ---------- walking ----------
  const RA=LOT2D[3],RB=LOT2D[1],rl=Math.hypot(RB[0]-RA[0],RB[1]-RA[1]),ru=[(RB[0]-RA[0])/rl,(RB[1]-RA[1])/rl],rn2=ru[1]*-1<0?[ru[1],-ru[0]]:[-ru[1],ru[0]];
  const roadStrip=(X,Z)=>{const a=X-RA[0],b=Z-RA[1],u=a*ru[0]+b*ru[1],e=a*rn2[0]+b*rn2[1];return e>-1&&e<15.5&&u>-300&&u<rl+300};
  const inside=(x,z)=>{const s=W2S(x,z);return insideLot(...s)||roadStrip(...s)};
  const hits=(x,z)=>!inside(x,z)||solid.some(q=>{if(want[q.id]<1)return false;if(typeof q==='function')return q(x,z);const[F,a,b]=q,[e,n]=loc(F,x,z);return Math.abs(e)<a&&Math.abs(n)<b});
  const wall=hits,free=(x,z)=>{for(let r=0;r<34;r+=1.5)for(let a=0;a<6.28;a+=.6){const p=[x+Math.cos(a)*r,z+Math.sin(a)*r];if(!hits(...p))return p;if(!r)break}return[x,z]};
  const move=(dx,dz)=>{const hits=(x,z)=>wall(x,z)||deck(x,z)-deck(cam.e[0],cam.e[2])>.45;const n=Math.max(1,Math.ceil(Math.hypot(dx,dz)/.3));let any=false;dx/=n;dz/=n;for(let i=0;i<n;i++){const x=cam.e[0]+dx,z=cam.e[2]+dz;if(!hits(x,z)){cam.e[0]=x;cam.e[2]=z}else if(!hits(x,cam.e[2]))cam.e[0]=x;else if(!hits(cam.e[0],z))cam.e[2]=z;else{if(hits(cam.e[0],cam.e[2]))[cam.e[0],cam.e[2]]=free(cam.e[0],cam.e[2]);return any}any=true}return any};
  function goEye(x,z,yaw,pit=-.04,ms=1300){const was=mode==='walk';mode='walk';glide({e:[x,gnd(x,z)+1.68,z],yaw,pit},ms,()=>{});if(!was&&opts.onWalk)opts.onWalk(true)}
  const face=(p,q)=>Math.atan2(q[0]-p[0],-(q[1]-p[1]));
  function enterWalk(){const g=byId.gate;let p,q;if(g){p=wld(frame(g.p),17,-1);q=g.p}else{p=S2W(...toScene(-6,14.5));q=S2W(...toScene(60,30))}goEye(...p,face(p,q),-.02,1600)}
  function exitWalk(){if(mode!=='walk')return;keys.clear();joy[0]=joy[1]=0;mode='orbit';look(viewOf('road'),1200);if(opts.onWalk)opts.onWalk(false)}
  function walkTo(id){const o=byId[id];if(!o)return false;const q=LP(o),r=ringOf(id);let p=null;if(r){const F=frame(r.p),[e,n]=loc(F,...q),k=/^bath_(pool|plunge|fire)/.test(id)?-.1:/^bath/.test(id)?.28:.52;p=free(...wld(F,e*k,n*k))}
    else if(o.s==='amphitheater')p=free(...wld(frame(o.p,o.a),0,-(o.r+5)));
    else{const d=sizeOf(o)/2+(o.plant?3:Math.max(6,Math.min(14,sizeOf(o)*.55))),a0=Math.atan2(cam.e[2]-q[1],cam.e[0]-q[0]);for(let i=0;i<24&&!p;i++){const a=a0+(i%2?1:-1)*Math.ceil(i/2)*.27,c=[q[0]+Math.cos(a)*d,q[1]+Math.sin(a)*d];if(!hits(...c))p=c}p=p||free(...q)}
    goEye(...p,face(p,q),clamp(((o.h||1.5)*.45-1.6)/Math.max(4,Math.hypot(p[0]-q[0],p[1]-q[1])),-.15,.25));return true}
  function walkToPoint(X,Z){const p=S2W(X,Z);if(mode==='walk'){if(!fly)goal=p;request()}else goEye(...free(...p),orb.yaw)}
  const joy=[0,0],keys=new Set;function setJoy(x,y){joy[0]=x;joy[1]=-y;if(x||y)goal=null;request()}
  function faceNorth(){if(mode==='walk'){cam.yaw=T0;request()}}

  // ---------- selection and picking ----------
  const selU=[0,0,0,0],cellU=[0,0,0,0],blkU=[0,0,0,0];let selId=-1;
  function select(id){const o=id&&byId[id];selId=o?o.i:-1;if(o){const q=LP(o);selU.splice(0,4,q[0],q[1],(ringOf(id)?2.4:sizeOf(o)/2*(o.w&&o.l?1.15:1))+1.2,1);cellU[3]=0}else selU[3]=0;request()}
  function selectCell(cx,cy){if(cx==null){cellU[3]=0;request();return}selU[3]=0;selId=-1;const p=S2W(cx+.5-FX,-(cy+.5)),b=S2W(Math.floor(cx/10)*10+5-FX,-(Math.floor(cy/10)*10+5));cellU.splice(0,4,p[0],p[1],0,1);blkU.splice(0,4,b[0],b[1],0,1);request()}
  const ray=(X,Y)=>{const M=matrices(),u=X/CW*2-1,v=1-Y/CH*2;return norm(M.F.map((f,i)=>f+M.R[i]*u*M.a/M.f+M.U[i]*v/M.f))};
  function pickG(X,Y){const d=ray(X,Y);let t=0;for(let i=0;i<900&&t<2600;i++){const p=cam.e.map((e,k)=>e+d[k]*t),g=p[1]-gnd(p[0],p[2]);if(g<.05)return[p[0],p[2]];t+=Math.max(.05,g*.6)}return null}
  const pfb=gl.createFramebuffer();{const c=gl.createRenderbuffer(),d=gl.createRenderbuffer();gl.bindFramebuffer(gl.FRAMEBUFFER,pfb);gl.bindRenderbuffer(gl.RENDERBUFFER,c);gl.renderbufferStorage(gl.RENDERBUFFER,gl.RGBA8,1,1);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.RENDERBUFFER,c);gl.bindRenderbuffer(gl.RENDERBUFFER,d);gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT24,1,1);gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,d);gl.bindFramebuffer(gl.FRAMEBUFFER,null)}
  // draws one pixel under the pointer with object numbers instead of colours
  function pickId(X,Y){const M=matrices(),nx2=X/CW*2-1,ny2=1-Y/CH*2,m=new Float32Array(M.m);for(let c=0;c<4;c++){m[c*4]=(M.m[c*4]-nx2*M.m[c*4+3])*CW;m[c*4+1]=(M.m[c*4+1]-ny2*M.m[c*4+3])*CH}const Q={...M,m};
    gl.bindFramebuffer(gl.FRAMEBUFFER,pfb);gl.viewport(0,0,1,1);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.enable(gl.DEPTH_TEST);gl.disable(gl.BLEND);
    use(pTp,Q,0);gl.bindVertexArray(vT);gl.drawElements(gl.TRIANGLES,index.length,gl.UNSIGNED_INT,0);use(pBp,Q,0);gl.bindVertexArray(vB);gl.drawArrays(gl.TRIANGLES,0,nB);const u=use(pLp,Q,0);gl.uniform3fv(u.uR,M.R);gl.uniform3fv(u.uUp,M.U);gl.bindVertexArray(vL2);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,nLf);use(pFp,Q,0);gl.bindVertexArray(vF);gl.drawArrays(gl.TRIANGLES,0,nF);
    const px=new Uint8Array(4);gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,px);gl.bindFramebuffer(gl.FRAMEBUFFER,null);return px[2]?px[0]+px[1]*256:-1}
  const FLAT=['flat','flat_dashed','ring_path','ring_sectors'];
  function pick(x,y){const r=cv.getBoundingClientRect(),X=x-r.left,Y=y-r.top,i=pickId(X,Y),o=data.objects[i];if(o&&!FLAT.includes(o.shape))return{id:o.id};const g=pickG(X,Y);if(!g)return null;const[sx2,sz2]=W2S(...g),[d,q]=fromScene(sx2,sz2);return{ground:{d,y:q,X:sx2,Z:sz2,inside:insideLot(sx2,sz2)}}}

  // ---------- labels ----------
  const LL=document.createElement('div');LL.className='m3-labels';container.appendChild(LL);
  const LABELED=new Set(['building','wellness','landmark','farm','feature','water','lodging','residence','parking','utility']);
  const cut=s=>String(s||'').split(/ — | \(|:/)[0];
  const labels=[];for(const z of data.zones){const m=zoneMid(z.d_from,z.d_to);if(!m)continue;const w=S2W(...m);labels.push({ru:cut(z.name_ru),en:cut(z.name_en),x:w[0],z:w[1],y:6,zone:true,nb:z.no_build})}
  for(const o of P.obj)if(LABELED.has(o.c)&&!/^rock_fence/.test(o.id)){const q=LP(o),s=byRaw[o.id];labels.push({ru:cut(s.name_ru),en:cut(s.name_en||s.name_ru),x:q[0],z:q[1],y:o.s==='amphitheater'?15:o.s==='berm_ring'?6.5:(o.h||1)+1.4,o})}
  for(const l of labels){l.el=document.createElement('div');l.el.className='m3-label'+(l.zone?' zone':'')+(l.nb?' nobuild':'');l.el.style.display='none';LL.appendChild(l.el)}
  function setLabelTexts(g){for(const l of labels){l.el.textContent=g==='en'&&l.en?l.en:l.ru;l.hw=0}request()}
  // on foot the earth hides what is inside a ring, and inside it the ring's own name is not needed
  const seen=id=>{if(mode!=='walk')return true;const inn=(q,r)=>q&&Math.hypot(cam.e[0]-q.p[0],cam.e[2]-q.p[1])<r,b=inn(byId.bath_ring,11.5),h=inn(byId.homes_ring,18);return/^bath_ring/.test(id)?!b:/^bath_/.test(id)?b:/^homes_ring/.test(id)?!h:/^home_/.test(id)?h:!b};
  function placeLabels(M){const used=[],dk=l=>Math.hypot(l.x-cam.e[0],l.z-cam.e[2],mode==='orbit'?cam.e[1]:0),near=mode==='walk'?48:260,over=mode==='orbit'&&orb.d>190;for(const l of labels)l.k=dk(l)-(l.o&&l.o.i===selId?1e4:0);
    for(const l of [...labels].sort((a,b)=>(!!b.zone===!!a.zone?a.k-b.k:a.zone?-1:1))){let ok=state.layers.labels!==false&&!fly;if(ok)ok=l.zone?over:want[l.o.i]>0&&l.k<near&&!over&&seen(l.o.id);
      if(ok){const p=[l.x,hAt(l.x,l.z)*ex+l.y,l.z],c=[0,1,2,3].map(r=>M.m[r]*p[0]+M.m[4+r]*p[1]+M.m[8+r]*p[2]+M.m[12+r]),X=(c[0]/c[3]*.5+.5)*CW,Y=(.5-c[1]/c[3]*.5)*CH;ok=c[3]>2&&X>0&&X<CW&&Y>50&&Y<CH-40;if(ok){if(!l.hw){l.el.style.display='block';l.hw=l.el.offsetWidth/2}ok=!used.some(q=>Math.abs(q[0]-X)<q[2]+l.hw+4&&Math.abs(q[1]-Y)<22);if(ok){used.push([X,Y,l.hw]);l.el.style.transform=`translate(-50%,-100%) translate(${X.toFixed(1)}px,${Y.toFixed(1)}px)`}}}
      const v=ok?'block':'none';if(l.el.style.display!==v)l.el.style.display=v}}

  // ---------- input: drag moves the map, right button or two fingers turn it ----------
  const ptr=new Map;let pinch=null;
  const plane=(X,Y)=>{const d=ray(X,Y),t=(orb.t[1]-cam.e[1])/d[1];return d[1]<-.02&&t<orb.d*5?[cam.e[0]+d[0]*t,cam.e[2]+d[2]*t]:null};
  const shift=(a,b)=>{if(!a||!b)return;orb.t[0]=clamp(orb.t[0]+a[0]-b[0],0,W);orb.t[2]=clamp(orb.t[2]+a[1]-b[1],0,H);orb.t[1]+=(hAt(orb.t[0],orb.t[2])*ex-orb.t[1])*.2;Object.assign(cam,orbCam(orb));request()};
  const rel=e=>{const r=cv.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
  const on=(t,n,f,o)=>{t.addEventListener(n,f,o);off.push(()=>t.removeEventListener(n,f,o))},off=[];
  on(cv,'pointerdown',e=>{try{cv.setPointerCapture(e.pointerId)}catch(q){}ptr.set(e.pointerId,rel(e));pinch=null;if(mode==='orbit'&&fly){fly=null}if(mode==='walk'&&!fly)goal=null});
  const up=e=>{ptr.delete(e.pointerId);pinch=null};on(cv,'pointerup',up);on(cv,'pointercancel',up);on(cv,'lostpointercapture',up);
  on(cv,'pointermove',e=>{const p=ptr.get(e.pointerId);if(!p||fly)return;if(e.pointerType==='mouse'&&!e.buttons){ptr.clear();return}const q=rel(e),dx=q[0]-p[0],dy=q[1]-p[1];ptr.set(e.pointerId,q);
    if(mode==='walk'){const k=e.pointerType==='mouse'?.0042:-.0045;cam.yaw+=dx*k;cam.pit=clamp(cam.pit-dy*k*.85,-1.2,1.1)}
    else if(ptr.size===2){const[a,b]=[...ptr.values()],l=Math.hypot(a[0]-b[0],a[1]-b[1]),t=Math.atan2(b[1]-a[1],b[0]-a[0]),m=(a[1]+b[1])/2;if(pinch){orb.d=clamp(orb.d*pinch.l/Math.max(20,l),9,1500);let w=t-pinch.t;w=Math.atan2(Math.sin(w),Math.cos(w));orb.yaw-=w;orb.pit=clamp(orb.pit+(m-pinch.m)*.004,.06,1.52)}pinch={l,t,m}}
    else if(e.buttons===2||e.shiftKey||e.ctrlKey){orb.yaw+=dx*.005;orb.pit=clamp(orb.pit+dy*.004,.06,1.52)}
    else shift(plane(...p),plane(...q));request()});
  on(cv,'contextmenu',e=>e.preventDefault());
  on(cv,'wheel',e=>{e.preventDefault();if(mode!=='orbit')return;fly=null;const d0=orb.d,k=Math.exp(clamp(e.deltaY,-240,240)*.0011),g=plane(...rel(e));orb.d=clamp(orb.d*k,9,1500);if(g){const f=1-orb.d/d0;orb.t[0]=clamp(orb.t[0]+(g[0]-orb.t[0])*f,0,W);orb.t[2]=clamp(orb.t[2]+(g[1]-orb.t[2])*f,0,H)}orb.t[1]+=(hAt(orb.t[0],orb.t[2])*ex-orb.t[1])*.3;request()},{passive:false});
  const typing=e=>e.target&&(/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)||e.target.isContentEditable),drop=()=>{keys.clear();joy[0]=joy[1]=0;request()};
  on(window,'keydown',e=>{if(e.altKey||e.metaKey||e.ctrlKey){drop();return}if(mode!=='walk'||typing(e)||!/^(Key[WASDQE]|Arrow|Shift)/.test(e.code))return;e.preventDefault();keys.add(e.code);if(!/^Shift/.test(e.code))goal=null;request()});
  on(window,'keyup',e=>keys.delete(e.code));on(window,'blur',drop);on(document,'visibilitychange',()=>{if(document.hidden)drop()});on(document,'focusin',e=>{if(typing(e))drop()});
  const ro=new ResizeObserver(()=>{CW=Math.max(1,container.clientWidth);CH=Math.max(1,container.clientHeight);request()});ro.observe(container);CW=Math.max(1,container.clientWidth);CH=Math.max(1,container.clientHeight);

  // ---------- drawing ----------
  gl.enable(gl.DEPTH_TEST);const NZ=Math.min(12,data.zones.length),zU=new Float32Array(48);data.zones.slice(0,NZ).forEach((z,i)=>zU.set([...hex(z.color),Number(z.d_from)],i*4));
  function matrices(){const cp=Math.cos(cam.pit),F=[Math.sin(cam.yaw)*cp,Math.sin(cam.pit),-Math.cos(cam.yaw)*cp],Rr=[Math.cos(cam.yaw),0,Math.sin(cam.yaw)],U=cross(Rr,F),a=CW/CH;
    const vf=2*Math.atan(Math.tan(fov*Math.PI/360)*(a<1?1.25:1)),f=1/Math.tan(vf/2),agl=cam.e[1]-hAt(cam.e[0],cam.e[2])*ex,n=agl<8?.15:agl<40?1:3,fr=14000,Q=cam.e;
    const v=[Rr[0],U[0],-F[0],0,Rr[1],U[1],-F[1],0,Rr[2],U[2],-F[2],0,-dot(Rr,Q),-dot(U,Q),dot(F,Q),1],B=[f/a,0,0,0,0,f,0,0,0,0,(fr+n)/(n-fr),-1,0,0,2*fr*n/(n-fr),0],m=new Float32Array(16);
    for(let i=0;i<4;i++)for(let j=0;j<4;j++){let s=0;for(let k=0;k<4;k++)s+=B[k*4+j]*v[i*4+k];m[i*4+j]=s}return{m,F,R:Rr,U,f,a,agl}}
  let SM=null;const TU={tG:0,tA:1,tC:2,tT:3,tH:4,tL:5,tM:6,tS:7,tF:8,tU:9,tV:10};
  const use=(o,M,t)=>{gl.useProgram(o.p);const u=o.u;u.uVP&&gl.uniformMatrix4fv(u.uVP,false,M.m);u.uSM&&gl.uniformMatrix4fv(u.uSM,false,SM);u.uEye&&gl.uniform3fv(u.uEye,cam.e);u.uSun&&gl.uniform3fv(u.uSun,SUN);u.uD&&gl.uniform3fv(u.uD,D.d);u.uSize&&gl.uniform2f(u.uSize,W,H);u.uLot&&gl.uniform4fv(u.uLot,LOT);u.uEx&&gl.uniform1f(u.uEx,ex);u.uK&&gl.uniform1f(u.uK,kP);u.uT&&gl.uniform1f(u.uT,calm?0:t/1000%3600);
    u.HZ&&gl.uniform3fv(u.HZ,mood.HC);u.SUNC&&gl.uniform3fv(u.SUNC,mood.SC);u.AMB&&gl.uniform3fv(u.AMB,mood.AC);u.uMood&&gl.uniform4f(u.uMood,...mood.g,mood.n);u.uLamp&&gl.uniform4fv(u.uLamp,lampA);u.uLn&&gl.uniform1i(u.uLn,lampN);u.uSelId&&gl.uniform1i(u.uSelId,selId);for(const k in TU)u[k]&&gl.uniform1i(u[k],TU[k]);return u};
  const cells=o=>{gl.uniform4fv(o.uC,D.cells.flatMap(c=>c.slice(0,4)));gl.uniform1fv(o.uAs,D.cells.map(c=>c[4]))};
  let scale=1,slow=0;
  function draw(t){const dpr=Math.min(devicePixelRatio||1,1.75)*scale,w=Math.max(1,Math.round(CW*dpr)),h=Math.max(1,Math.round(CH*dpr));if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h}
    const M=matrices();let u;
    const r=mode==='walk'||fly&&M.agl<20?62:clamp(orb.d*.62,40,330),c=M.agl<20?[cam.e[0]+M.F[0]*r*.72,cam.e[1],cam.e[2]+M.F[2]*r*.72]:[orb.t[0],hAt(orb.t[0],orb.t[2])*ex,orb.t[2]];SM=smat(c,r);
    for(const o of T)o.k=(o.x-cam.e[0])*M.F[0]+(o.z-cam.e[2])*M.F[2];T.sort((a,b)=>b.k-a.k);T.forEach((o,i)=>{bA.set([o.x,o.y,o.z,o.h],i*4);bB.set([o.c,o.f],i*2)});
    gl.bindBuffer(gl.ARRAY_BUFFER,vTr.b0);gl.bufferSubData(gl.ARRAY_BUFFER,0,bA);gl.bindBuffer(gl.ARRAY_BUFFER,vTr.b1);gl.bufferSubData(gl.ARRAY_BUFFER,0,bB);
    gl.bindFramebuffer(gl.FRAMEBUFFER,fb);gl.viewport(0,0,SR,SR);gl.clear(gl.DEPTH_BUFFER_BIT);gl.enable(gl.POLYGON_OFFSET_FILL);gl.polygonOffset(2,3);gl.activeTexture(gl.TEXTURE7);gl.bindTexture(gl.TEXTURE_2D,null);
    use(pBs,M,t);gl.bindVertexArray(vB);gl.drawArrays(gl.TRIANGLES,0,nB);u=use(pLs,M,t);gl.uniform3fv(u.uR,LR);gl.uniform3fv(u.uUp,LU);gl.bindVertexArray(vL2);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,nLf);use(pFs,M,t);gl.bindVertexArray(vF);gl.drawArrays(gl.TRIANGLES,0,nF);
    u=use(pTs,M,t);cells(u);gl.uniform3fv(u.uR,LR);gl.bindVertexArray(vTr);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,nT);
    gl.disable(gl.POLYGON_OFFSET_FILL);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.bindTexture(gl.TEXTURE_2D,dt);
    gl.viewport(0,0,w,h);gl.clear(gl.DEPTH_BUFFER_BIT|gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);u=use(pS,M,t);gl.bindVertexArray(vG);gl.uniform3fv(u.uF,M.F);gl.uniform3fv(u.uR,M.R.map(x=>x*M.a/M.f));gl.uniform3fv(u.uU,M.U.map(x=>x/M.f));gl.drawArrays(gl.TRIANGLES,0,3);gl.enable(gl.DEPTH_TEST);
    use(pB,M,t);gl.bindVertexArray(vB);gl.enable(gl.BLEND);gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE);gl.drawArrays(gl.TRIANGLES,0,nB);gl.disable(gl.BLEND);
    u=use(pL,M,t);gl.bindVertexArray(vP);gl.uniform4f(u.uK2,.045,.035,.028,1);gl.drawArrays(gl.TRIANGLES,0,tri.length/4);
    u=use(pT,M,t);gl.uniform2fv(u.uP,D.poly.flat());gl.uniform4fv(u.uZ,zU);gl.uniform1i(u.uZn,NZ);gl.uniform1f(u.uZone,zone);gl.uniform4fv(u.uSel,selU);gl.uniform4fv(u.uCell,cellU);gl.uniform4fv(u.uBlk,blkU);gl.bindVertexArray(vT);gl.drawElements(gl.TRIANGLES,index.length,gl.UNSIGNED_INT,0);
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);gl.colorMask(true,true,true,false);
    u=use(pLf,M,t);gl.uniform3fv(u.uR,M.R);gl.uniform3fv(u.uUp,M.U);gl.bindVertexArray(vL2);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,nLf);use(pF,M,t);gl.bindVertexArray(vF);gl.drawArrays(gl.TRIANGLES,0,nF);
    u=use(pTf,M,t);gl.uniform3fv(u.uR,M.R);gl.uniform1f(u.uTilt,clamp(-Math.sin(cam.pit),0,1)*.75);gl.bindVertexArray(vTf);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,nTf);
    if(M.agl<34){u=use(pG,M,t);gl.uniform4fv(u.uC,CELLS.flatMap(c=>c.slice(0,4)));gl.uniform1fv(u.uAs,CELLS.map(c=>c[4]));gl.uniform3fv(u.uR,M.R);gl.uniform1f(u.uTilt,clamp(-Math.sin(cam.pit),0,1)*.7);gl.bindVertexArray(vG);
      for(const[cs,n,a,b]of LOD){gl.uniform4f(u.uG,cs,n,a,b);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,n*n)}}
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);gl.colorMask(true,true,true,true);
    gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);gl.depthMask(false);u=use(pL,M,t);gl.bindVertexArray(vL);gl.uniform4f(u.uK2,.07,.08,.09,.6);gl.drawArrays(gl.LINES,0,ln.length/4);
    gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);u=use(pTr,M,t);cells(u);const k=clamp(-Math.sin(cam.pit),0,1)*.75;gl.uniform3fv(u.uR,M.R);gl.uniform3fv(u.uUp,norm([M.U[0]*k,1-k+M.U[1]*k,M.U[2]*k]));gl.bindVertexArray(vTr);gl.drawArraysInstanced(gl.TRIANGLE_STRIP,0,4,nT);
    gl.depthMask(true);gl.disable(gl.BLEND);placeLabels(M);if(frameHook)frameHook(camera,controls)}
  const LOD=touch?[[.7,70,0,22],[2.3,60,20,64]]:[[.6,100,0,28],[2,90,26,86]],vG=gl.createVertexArray();
  let lastT=0,raf=0;
  function step(t){const dt=Math.min(.05,Math.max(0,(t-lastT)/1000));
    // keep it smooth on weak phones: lower the resolution when frames take too long
    if(dirty&&lastT){slow=slow*.9+Math.min(100,t-lastT)*.1;if(slow>42&&scale>.55){scale*=.85;slow=20}}lastT=t;
    const exT=state.layers.relief?4:1,zT=state.layers.zones!==false?1:0,kk=[...keys].some(k=>!/^Shift/.test(k)),jy=joy[0]||joy[1],mv=mode==='walk'&&!fly&&(kk||jy||goal);
    if(fly||mv||ex!==exT||zone!==zT||visMoving||kP<1)dirty=true;
    if(ex!==exT){ex+=(exT-ex)*(calm?1:Math.min(1,dt*5));if(Math.abs(ex-exT)<.004)ex=exT;orb.t[1]=hAt(orb.t[0],orb.t[2])*ex}
    if(zone!==zT){zone+=(zT-zone)*(calm?1:Math.min(1,dt*6));if(Math.abs(zone-zT)<.01)zone=zT}
    if(kP<1){kP=Math.min(1,kP+dt*1.6);visMoving=true}
    if(visMoving){let m=kP<1;for(let i=0;i<NID;i++){const d=want[i]-cur[i];if(d){cur[i]=Math.abs(d)<.02?want[i]:cur[i]+Math.sign(d)*Math.min(Math.abs(d),dt*1.8);m=true}}visMoving=m;visTex()}
    if(fly){let k=clamp((t-fly.t0)/fly.ms,0,1);const q=k*k*(3-2*k),{a,b}=fly;cam.e=a.e.map((v,i)=>v+(b.e[i]-v)*q);cam.yaw=a.yaw+(b.yaw-a.yaw)*q;cam.pit=a.pit+(b.pit-a.pit)*q;const g=hAt(cam.e[0],cam.e[2])*ex+1.6;if(cam.e[1]<g)cam.e[1]=g;if(k===1){const f=fly.done;fly=null;f&&f()}}
    else if(mode==='orbit'){Object.assign(cam,orbCam(orb));const g=hAt(cam.e[0],cam.e[2])*ex+1.7;if(cam.e[1]<g)cam.e[1]=g}
    else{if(mv){let f=(keys.has('KeyW')||keys.has('ArrowUp')?1:0)-(keys.has('KeyS')||keys.has('ArrowDown')?1:0)+joy[1],s=(keys.has('KeyD')?1:0)-(keys.has('KeyA')?1:0)+joy[0],tu=(keys.has('ArrowRight')||keys.has('KeyE')?1:0)-(keys.has('ArrowLeft')||keys.has('KeyQ')?1:0),v=(keys.has('ShiftLeft')||keys.has('ShiftRight')?13:4.6)*(jy?1.25:1);cam.yaw+=tu*1.5*dt;
        if(goal){const dx=goal[0]-cam.e[0],dz=goal[1]-cam.e[2],l=Math.hypot(dx,dz),g=Math.min(l,Math.max(5,Math.min(18,l*.8))*dt);if(l<.4||!move(dx/l*g,dz/l*g))goal=null}else if(f||s)move((Math.sin(cam.yaw)*f+Math.cos(cam.yaw)*s)*v*dt,(-Math.cos(cam.yaw)*f+Math.sin(cam.yaw)*s)*v*dt)}{const y=eyeH(cam.e);cam.e[1]=calm||Math.abs(y-cam.e[1])>2?y:cam.e[1]+(y-cam.e[1])*Math.min(1,dt*9);if(Math.abs(y-cam.e[1])>.01)dirty=true}}
    if(dirty||(mode==='walk'&&!calm)){dirty=false;draw(t)}}
  function tick(t){if(dead)return;raf=requestAnimationFrame(tick);if(container.clientWidth)step(t)}

  // what the page UI expects from the scene (same names as the old three.js viewer)
  const camera={get position(){const s=W2S(cam.e[0],cam.e[2]);return new V3(s[0],cam.e[1],s[1])},getWorldDirection(v){const c=Math.cos(cam.pit),d=D2S([Math.sin(cam.yaw)*c,Math.sin(cam.pit),-Math.cos(cam.yaw)*c]);return v.set(...d)}};
  const controls={get target(){const s=W2S(orb.t[0],orb.t[2]);return new V3(s[0],orb.t[1],s[1])}};
  Object.assign(orb,viewOf('road'));Object.assign(cam,orbCam(orb));applyFilters();kP=1;setNight(false);bar.remove();raf=requestAnimationFrame(tick);
  return{THREE:{Vector3:V3},renderer:{domElement:cv},camera,controls,state,setView,flyTo,focusObject,select,pick,applyFilters,setNight,request,setLabelTexts,selectCell,setSunStudy,amphDayStats,sunDir,enterWalk,exitWalk,walkTo,walkToPoint,setJoy,faceNorth,canStand:(X,Z)=>!hits(...S2W(X,Z)),get walking(){return mode==='walk'},onFrame(f){frameHook=f;request()},
    dispose(){dead=true;cancelAnimationFrame(raf);ro.disconnect();off.forEach(f=>f());const x=gl.getExtension('WEBGL_lose_context');x&&x.loseContext();container.innerHTML=''},
    __test:{cam,orb,byId,wld,frame,T0,S2W,W2S,D,LOT2D,want,hits,stop(){cancelAnimationFrame(raf);dead=true},step,setMode(m){mode=m;fly=null;goal=null}}};

}

// Six views of a GLB in one picture, to judge a raw model: node tools/art/view.mjs <model.glb> <out.png>
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
const [glb,out]=process.argv.slice(2);
const nm=new URL('../../node_modules/three/',import.meta.url).pathname;
const html=`<body style="margin:0"><script type="importmap">{"imports":{"three":"/three/build/three.module.js","three/addons/":"/three/examples/jsm/"}}</script><script type="module">
import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
const r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(1500,1000);r.setScissorTest(true);document.body.append(r.domElement);
const g=(await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/m.glb')).scene;const L=new URLSearchParams(location.search).get('lod');if(L)for(const n of ['hive_lod0','hive_lod1'])if(n!==L)g.getObjectByName(n)?.removeFromParent();const s=new T.Scene();s.background=new T.Color('#999');s.add(g,new T.HemisphereLight('#fff','#888',2.2));const d=new T.DirectionalLight('#fff',2);d.position.set(3,5,4);s.add(d);
const b=new T.Box3().setFromObject(g),c=b.getCenter(new T.Vector3()),z=b.getSize(new T.Vector3());const R=z.length();let tri=0,info=[];g.traverse(o=>{if(o.isMesh){tri+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;info.push([o.name,o.material.name,o.material.metalness=0,o.material.roughness,o.material.map?.image?.width])}});
const V=[[0,.45,1],[1,.45,0],[0,.45,-1],[-1,.45,0],[0.01,1,0],[.6,.1,.8]];
V.forEach((v,i)=>{const cam=new T.PerspectiveCamera(30,1,.01,100*R);cam.position.set(...v).normalize().multiplyScalar(R*1.6).add(c);cam.lookAt(c);const x=(i%3)*500,y=500-Math.floor(i/3)*500;r.setViewport(x,y,500,500);r.setScissor(x,y,500,500);r.render(s,cam)});
window.done={tri,size:z.toArray(),min:b.min.toArray(),info};</script>`;
const srv=http.createServer((q,a)=>{const u=q.url.split('?')[0];if(u=='/'){a.setHeader('content-type','text/html');return a.end(html)}const f=u=='/m.glb'?glb:path.join(nm,path.normalize(u.replace('/three/','')));try{a.setHeader('content-type',f.endsWith('js')?'text/javascript':'application/octet-stream');a.end(fs.readFileSync(f))}catch{a.statusCode=404;a.end()}}).listen(0);
const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:1500,height:1000}});p.on('pageerror',e=>console.log(e.message));
await p.goto('http://localhost:'+srv.address().port+'/?lod='+(process.argv[4]||''));await p.waitForFunction('window.done',null,{timeout:60000});console.log(JSON.stringify(await p.evaluate('window.done')));await p.screenshot({path:out});await b.close();srv.close();

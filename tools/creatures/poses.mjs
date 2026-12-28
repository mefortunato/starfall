#!/usr/bin/env node
// Every clip of one of our own creature models as rows of poses, seen from three-quarters in front, to judge a rig:
//   node tools/creatures/poses.mjs broodmother out.png [--clips Idle,Walk] [--cols 6] [--side]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(`--${k}`); return i < 0 ? d : argv.splice(i, 2)[1]; };
const side = argv.includes('--side') && !!argv.splice(argv.indexOf('--side'), 1), only = opt('clips', ''), cols = Number(opt('cols', 6)), [name, out] = argv;
const root = path.resolve(new URL('../..', import.meta.url).pathname), C = 260;
const html = `<body style="margin:0"><canvas id=o></canvas><script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script><script type="module">
import * as T from 'three';import{GLTFLoader}from'three/addons/loaders/GLTFLoader.js';import{MeshoptDecoder}from'three/addons/libs/meshopt_decoder.module.js';
const g=await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/client/public/models/${name}.glb'),only=${JSON.stringify(only)}.split(',').filter(Boolean);
const clips=g.animations.filter(a=>!only.length||only.includes(a.name.split('|')[1])),cols=${cols},r=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});r.setSize(${C},${C});
const s=new T.Scene();s.background=new T.Color('#8a9096');s.add(new T.HemisphereLight('#fff','#667',2.4));const d=new T.DirectionalLight('#fff',2);d.position.set(3,5,4);s.add(d,new T.GridHelper(4,20,'#666','#777'),g.scene);
g.scene.traverse(o=>{if(o.isMesh){o.frustumCulled=false;o.material.emissiveIntensity=.8}});
const c=new T.PerspectiveCamera(32,1,.01,50);c.position.set(${side ? '3.4,.7,0' : '1.9,1.3,2.4'});c.lookAt(0,.45,0);const o=document.getElementById('o');o.width=cols*${C};o.height=clips.length*${C};const q=o.getContext('2d');q.font='14px monospace';
clips.forEach((a,y)=>{const m=new T.AnimationMixer(g.scene),k=m.clipAction(a);k.setLoop(T.LoopOnce);k.clampWhenFinished=true;k.play();for(let x=0;x<cols;x++){m.setTime(a.duration*x/(cols-1)*.9999);r.render(s,c);q.drawImage(r.domElement,x*${C},y*${C});q.fillStyle='#fff';q.fillText((x?'':a.name.split('|')[1]+' ')+(a.duration*x/(cols-1)).toFixed(2)+' s',x*${C}+6,y*${C}+16)}m.stopAllAction()});window.done=[o.width,o.height]</script>`;
const srv = http.createServer((q, a) => {
  if (q.url === '/') { a.setHeader('content-type', 'text/html'); return a.end(html); }
  const f = path.join(root, path.normalize(q.url));
  try { a.setHeader('content-type', f.endsWith('js') ? 'text/javascript' : 'application/octet-stream'); a.end(fs.readFileSync(f)); } catch { a.statusCode = 404; a.end(); }
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const { chromium } = createRequire(import.meta.url)('playwright');
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] }), p = await b.newPage();
p.on('pageerror', (e) => console.log(e.message));
await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction('window.done', null, { timeout: 60000 });
await p.locator('#o').screenshot({ path: out }); await b.close(); srv.close();

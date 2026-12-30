// Can the tests fail at all? Compares this version with itself, but with a small change made in the second page, and looks whether each test names it.      gpu.sh node selftest.mjs [model] [test ...]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url)),
  words = process.argv.slice(2),
  tests = words.filter(w => fs.existsSync(path.join(HERE, w + '.mjs'))),
  models = words.filter(w => !tests.includes(w));
const std = '[...T.materials().keys()].filter(m=>m.isMeshStandardMaterial&&m.map)',
  mesh = 'const L=[];house.scene.traverse(o=>{if(o.isMesh&&!o.isInstancedMesh&&o.geometry.attributes.uv&&o.geometry.index)L.push(o)});';
/** [test, options, change, what must be in the report] */
const CASES = [
  [
    'shaders',
    [],
    `const L=${std},m=L[5],f=m.onBeforeCompile;m.onBeforeCompile=(s,r)=>{f(s,r);s.fragmentShader=s.fragmentShader.replace('0.0','0.001');};m.customProgramCacheKey=()=>'changed';m.needsUpdate=true;L[9].roughness+=.001;L[12].map=L[13].map===L[12].map?L[30].map:L[13].map;L[20].customProgramCacheKey=L[40].customProgramCacheKey;house.setLook=(f=>function(n){f.call(this,n);this.u.uFilm.value+=.0001;})(house.setLook);house.u.uFilm.value+=.0001;house.scene.fog.density*=1.0001;`,
    [/materials with another shader/, /roughness/, /map/, /uFilm/],
  ],
  [
    'shaders',
    ['low'],
    'house.setTime=(f=>function(t){f.call(this,t);this.u.uHaze.value.x*=1.0001;})(house.setTime);',
    [/differences of light/, /uHaze/],
  ],
  [
    'scene',
    [],
    mesh +
      'L[3].matrixAutoUpdate=false;L[3].matrixWorld.elements[12]+=.001;L[3].matrix.elements[12]+=.001;L[7].layers.enable(9);L[9].geometry.attributes.uv.array[5]+=1e-4;L[11].renderOrder=2;L[13].castShadow=!L[13].castShadow;L[15].geometry.index.array[4]=L[15].geometry.index.array[5];',
    [/matrix/, /layers/, /attr uv/, /renderOrder/, /castShadow/, /index/],
  ],
  ['pixels', ['quick', '--only=day'], 'house.exposureBias*=1.02;', [/ [1-9]\d* difference/]],
  [
    'pixels',
    ['quick', '--only=night'],
    'house.scene.traverse(o=>{if(o.isMesh&&/siding|wall|bedd|deck/.test(o.name)){o.matrixAutoUpdate=false;o.matrix.elements[13]+=.01;o.matrixWorldNeedsUpdate=true;}});',
    [/ [1-9]\d* difference/],
  ],
  ['walk', ['--only=place'], 'house.player.eye+=1e-4;', [/first at step/, /cam/]],
  ['walk', ['--only=walk'], 'house.speed.walk*=1.0001;', [/first at step/, /pos/]],
  ['walk', ['--only=time'], "house.setLook=(f=>function(n){f.call(this,n);this.dispatchEvent({type:'look',look:n});})(house.setLook);", [/events/]],
  ['walk', ['--only=tour'], 'const f=tour.start;tour.start=async t=>f(t+1e-3);', [/first at step/]],
  ['bench', ['--pairs=1'], 'house.onUpdate(()=>{const t=performance.now();while(performance.now()-t<1.5);});', [/SLOWER/]],
];
let bad = 0;
for (const m of models.length ? models : ['starter'])
  for (const [t, o, js, want] of CASES) {
    if (tests.length && !tests.includes(t)) continue;
    const p = spawn(process.execPath, [path.join(HERE, t + '.mjs'), m, '--sides=new,new', '--show=40', ...o, '--inject=' + js], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let s = '';
    p.stdout.on('data', d => (s += d));
    p.stderr.on('data', d => (s += d));
    const code = await new Promise(r => p.on('exit', r)),
      miss = want.filter(w => !w.test(s.split('injected into the second page')[1]?.split('\n').slice(1).join('\n') ?? s)),
      ok = code === 1 && !miss.length;
    bad += !ok;
    console.log(
      `${ok ? 'ok   ' : 'WRONG'} ${m} ${t} ${o.join(' ')}: ${code === 1 ? 'reported' : 'exit code ' + code}${miss.length ? ', not mentioned: ' + miss.join(' ') : ''}   ${s.trim().split('\n').pop()}`
    );
    if (!ok)
      console.log(
        s
          .split('\n')
          .slice(-25)
          .map(l => '      ' + l.slice(0, 300))
          .join('\n')
      );
  }
console.log(bad ? `${bad} changes went unnoticed` : 'every change was noticed');
process.exit(bad ? 1 : 0);

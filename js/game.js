import * as THREE from 'three';

const $ = (id) => document.getElementById(id);
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xc0c7c0);
scene.fog = new THREE.FogExp2(0xb7b5a1, 0.0038);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 350);
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.22;
renderer.info.autoReset = true;
document.getElementById('game-root').prepend(renderer.domElement);

const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const pointer = new THREE.Vector2(0, 0);
const keys = Object.create(null);
const projectiles = [];
const enemies = [];
const obstacles = [];
const effects = [];
let player, turret, barrel, gameStarted = false, paused = false, ended = false;
let playerSpeed = 0;
const spawnQueue = [];
let spawnQueueTimer = 0;
let health = 100, kills = 0, score = 0, fireCooldown = 0, hitFlash = 0;
let turretYaw = 0, turretTargetYaw = 0, cameraYaw = 0, cameraPitch = 0.32;
let pointerLocked = false;
const tankPresets = {
  scout:   {id:'scout',name:'РАЗВЕДЧИК',className:'ЛЁГКИЙ ТАНК',color:0x71896a,speed:19,health:88,damage:0.82,ammo:6,reload:3.35,scale:[.91,.92,.93]},
  assault: {id:'assault',name:'ШТУРМОВИК',className:'СРЕДНИЙ ТАНК',color:0x657e56,speed:15,health:112,damage:1.05,ammo:6,reload:3.8,scale:[1,1,1]},
  heavy:   {id:'heavy',name:'БАСТИОН',className:'ТЯЖЁЛЫЙ ТАНК',color:0x686f5e,speed:11.5,health:158,damage:1.42,ammo:5,reload:4.45,scale:[1.16,1.1,1.13]}
};
let selectedTank = tankPresets.assault;
const baseMaxAmmo = selectedTank.ammo;
let ammoInMag = baseMaxAmmo, reloadTimer = 0;
const baseReloadDuration = selectedTank.reload;
let upgradePoints = 300;
let upgradesOpen = false, upgradesWasPaused = false;
const moduleLevels = { armor:0, engine:0, loader:0, cannon:0, ammo:0, repair:0, stabilizer:0 };
const moduleDefs = [
  {id:'armor',icon:'⬟',name:'УСИЛЕННАЯ БРОНЯ',desc:'Дополнительные бронеплиты уменьшают урон от попаданий и авиаударов.',baseCost:260,max:3},
  {id:'engine',icon:'⚙',name:'ФОРСИРОВАННЫЙ ДВИГАТЕЛЬ',desc:'Повышает скорость движения вперёд и назад, помогая быстрее менять позицию.',baseCost:300,max:3},
  {id:'loader',icon:'↻',name:'УЛУЧШЕННЫЙ ЗАРЯЖАЮЩИЙ',desc:'Сокращает время перезарядки основного орудия.',baseCost:300,max:3},
  {id:'cannon',icon:'▰',name:'УСИЛЕННОЕ ОРУДИЕ',desc:'Каждый снаряд наносит больше игрового урона бронированным целям.',baseCost:360,max:3},
  {id:'ammo',icon:'▤',name:'УВЕЛИЧЕННАЯ БОЕУКЛАДКА',desc:'Добавляет два снаряда в магазин за каждый уровень.',baseCost:280,max:3},
  {id:'repair',icon:'✚',name:'РЕМОНТНЫЙ КОМПЛЕКТ',desc:'Увеличивает максимальное здоровье и восстанавливает часть прочности при покупке.',baseCost:320,max:3},
  {id:'stabilizer',icon:'◎',name:'СТАБИЛИЗАТОР БАШНИ',desc:'Немного повышает скорость наведения, сохраняя плавный поворот башни.',baseCost:280,max:3}
];
function getMaxAmmo(){ return selectedTank.ammo + moduleLevels.ammo * 2; }
function getMaxHealth(){ return selectedTank.health + moduleLevels.repair * 25; }
function getReloadDuration(){ return Math.max(2.35, selectedTank.reload - moduleLevels.loader * .45); }
function getDamageReduction(){ return Math.min(.3, (selectedTank.id==='heavy' ? .08 : 0) + moduleLevels.armor * .10); }
function getPlayerSpeed(){ return selectedTank.speed * (1 + moduleLevels.engine * .12); }
function getShellDamage(){ return selectedTank.damage + moduleLevels.cannon; }
function getTurretTraverse(){ return .58 + moduleLevels.stabilizer * .09; }
function moduleCost(def, level=moduleLevels[def.id]){ return Math.round((def.baseCost * (1 + level * .62))/10)*10; }
function totalModuleLevels(){ return Object.values(moduleLevels).reduce((sum,n)=>sum+n,0); }
const aircraft = [], airBombs = [];
const supportBombs = [];
let airSupportPlane = null;
let bombSightActive = false;
let bombSightTarget = new THREE.Vector3();
let bombAimMarker = null;
const AIR_SUPPORT_COST = 800;
const SUPPORT_BOMBS_PER_CALL = 3;
const ARTILLERY_COST = 1000;
const artilleryShells = [];
const artilleryMarkers = [];
let airRaidTimer = 17;
let lastToast = 0, briefingTimer = 0, missionTransition = false, currentMission = -1;
let bossEnemy = null;
let screenTarget = null;

// Lighting and a set of ten distinct forward-moving battle locations.
const hemiLight = new THREE.HemisphereLight(0xe8f3ff, 0x4c4633, 1.55);
scene.add(hemiLight, new THREE.AmbientLight(0xffffff, 0.28));
const sun = new THREE.DirectionalLight(0xffe6c8, 3.0);
sun.position.set(-45, 85, -35); sun.castShadow = true;
sun.shadow.mapSize.set(3072, 3072);
sun.shadow.camera.left = -115; sun.shadow.camera.right = 115; sun.shadow.camera.top = 115; sun.shadow.camera.bottom = -115;
sun.shadow.camera.near = 1; sun.shadow.camera.far = 300; sun.shadow.bias = -0.00022; sun.shadow.normalBias = 0.025;
sun.target.position.set(0,0,0); scene.add(sun, sun.target);
const fillLight = new THREE.DirectionalLight(0x9bbad0, 0.65); fillLight.position.set(45, 28, 55); scene.add(fillLight);

const mat = (color, roughness = 0.8, metalness = 0.05) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const locationGroup = new THREE.Group(); scene.add(locationGroup);
const groundCanvas=document.createElement('canvas');groundCanvas.width=groundCanvas.height=512;
const groundCtx=groundCanvas.getContext('2d');groundCtx.fillStyle='#9a8d6b';groundCtx.fillRect(0,0,512,512);
const groundNoise=groundCtx.getImageData(0,0,512,512);
for(let i=0;i<groundNoise.data.length;i+=4){const n=(Math.random()-.5)*32;groundNoise.data[i]=Math.max(0,145+n);groundNoise.data[i+1]=Math.max(0,133+n*.85);groundNoise.data[i+2]=Math.max(0,108+n*.68);groundNoise.data[i+3]=255;}
groundCtx.putImageData(groundNoise,0,0);
for(let i=0;i<3200;i++){const x=Math.random()*512,y=Math.random()*512,r=Math.random()*1.8+.2;groundCtx.fillStyle=Math.random()>.5?'rgba(45,43,35,.18)':'rgba(238,222,185,.19)';groundCtx.beginPath();groundCtx.ellipse(x,y,r*1.8,r,Math.random()*3.14,0,Math.PI*2);groundCtx.fill();}
const groundTexture=new THREE.CanvasTexture(groundCanvas);groundTexture.wrapS=groundTexture.wrapT=THREE.RepeatWrapping;groundTexture.repeat.set(17,17);groundTexture.colorSpace=THREE.SRGBColorSpace;groundTexture.anisotropy=renderer.capabilities.getMaxAnisotropy();
const groundMat=new THREE.MeshStandardMaterial({color:0xffffff,map:groundTexture,roughness:1});
const ground=new THREE.Mesh(new THREE.PlaneGeometry(480,480),groundMat);ground.rotation.x=-Math.PI/2;ground.receiveShadow=true;scene.add(ground);

const spawnLanes=[-24,0,24];
const locationThemes=[
  {name:'КРАСНЫЙ КАНЬОН',kind:'desert',ground:0xc8a66e,sky:0xd9c3a0,fog:0xcbb38e,density:.0032,sun:0xffdfb3,intensity:3.1},
  {name:'СУХОЕ РУСЛО',kind:'badlands',ground:0xb6a27c,sky:0xc5c7bd,fog:0xb8b39f,density:.0042,sun:0xffe7c8,intensity:2.7},
  {name:'ЗАБРОШЕННЫЙ ГОРОД',kind:'urban',ground:0x74766f,sky:0xaeb9bc,fog:0x9ca6a6,density:.0052,sun:0xdce3e0,intensity:2.0},
  {name:'ПОРТ СНАБЖЕНИЯ',kind:'industrial',ground:0x777b78,sky:0xb1c0c5,fog:0x9eabb0,density:.0046,sun:0xe4e5dc,intensity:2.2},
  {name:'РАЗРУШЕННЫЙ МОСТ',location:'РАЗРУШЕННЫЙ МОСТ',kind:'river',ground:0x777b71,sky:0xb8c6c3,fog:0x9eaaa1,density:.0048,sun:0xe6e0c9,intensity:2.1},
  {name:'ХВОЙНАЯ ДОЛИНА',kind:'forest',ground:0x68775f,sky:0xaebfc0,fog:0x899b91,density:.006,sun:0xd5e3ce,intensity:1.9},
  {name:'РАДИОВЫШКА',location:'РАДИОВЫШКА',kind:'highland',ground:0x8a877a,sky:0xb8c2c8,fog:0x9ca9ad,density:.004,sun:0xf0e5ca,intensity:2.4},
  {name:'СТАЛЬНОЙ КОРИДОР',location:'СТАЛЬНОЙ КОРИДОР',kind:'fortress',ground:0x555e5d,sky:0x9ba8ae,fog:0x737e82,density:.005,sun:0xc6d0d2,intensity:1.65},
  {name:'ПОСЛЕДНИЙ РУБЕЖ',location:'ПОСЛЕДНИЙ РУБЕЖ',kind:'dusk',ground:0x796857,sky:0x8d8179,fog:0x786d69,density:.005,sun:0xffa875,intensity:1.8},
  {name:'КРЕПОСТЬ «ТИТАНА»',kind:'night',ground:0x434d50,sky:0x52616b,fog:0x46545d,density:.0062,sun:0x9bb4ce,intensity:1.15}
];
function addWorldObstacle(mesh,x,z,r){locationGroup.add(mesh);obstacles.push({x,z,r});return mesh;}
function addRock(x,z,size,color=0x777365){
  const rock=new THREE.Mesh(new THREE.DodecahedronGeometry(size,1),mat(color,.98));
  rock.position.set(x,size*.42,z);rock.scale.set(1.2,.72,.9);rock.rotation.set(Math.random(),Math.random(),Math.random());rock.castShadow=true;rock.receiveShadow=true;
  return addWorldObstacle(rock,x,z,size*.9);
}
function addPine(x,z,scale=1,leaf=0x52664a,snow=false){
  const g=new THREE.Group();
  const trunk=new THREE.Mesh(new THREE.CylinderGeometry(.2*scale,.3*scale,2.2*scale,8),mat(0x574837));trunk.position.y=1.1*scale;trunk.castShadow=true;g.add(trunk);
  for(let i=0;i<4;i++){
    const crown=new THREE.Mesh(new THREE.ConeGeometry((1.35-i*.17)*scale,2.25*scale,8),mat(snow&&i===0?0xbec9c7:leaf,.95));
    crown.position.y=(2.0+i*.72)*scale;crown.castShadow=true;crown.receiveShadow=true;g.add(crown);
  }
  g.position.set(x,0,z);locationGroup.add(g);obstacles.push({x,z,r:1.0*scale});
}
function addBuilding(x,z,w=10,h=7,d=9,color=0x77786f,lit=false){
  const g=new THREE.Group(), wallMat=mat(color,.94), trimMat=mat(0x454b49,.82,.12);
  const main=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),wallMat);main.position.y=h/2;main.castShadow=true;main.receiveShadow=true;g.add(main);
  const roof=new THREE.Mesh(new THREE.BoxGeometry(w+0.5,.35,d+.5),trimMat);roof.position.y=h+.12;roof.castShadow=true;g.add(roof);
  for(let side=-1;side<=1;side+=2){
    for(let row=0;row<2;row++)for(let col=0;col<2;col++){
      const windowMat=new THREE.MeshStandardMaterial({color:lit?0xffc66e:0x273438,emissive:lit?0xff8a32:0x11191d,emissiveIntensity:lit?1.1:.08,roughness:.35});
      const win=new THREE.Mesh(new THREE.BoxGeometry(.9,1.1,.08),windowMat);win.position.set(side*(w/2+.045),2.1+row*2.3,-d/2+1.7+col*2.2);g.add(win);
    }
  }
  g.position.set(x,0,z);g.rotation.y=(Math.random()-.5)*.14;return addWorldObstacle(g,x,z,Math.max(w,d)*.55);
}
function addRuin(x,z,rot=0,color=0x77776b){
  const g=new THREE.Group();
  const wall=new THREE.Mesh(new THREE.BoxGeometry(11,3.8,.85),mat(color,.96));wall.position.set(0,1.9,0);wall.rotation.z=-.08;wall.castShadow=true;wall.receiveShadow=true;g.add(wall);
  const broken=new THREE.Mesh(new THREE.BoxGeometry(4,2.0,.95),mat(0x686b63,.96));broken.position.set(-2.7,3.5,0);broken.rotation.z=.28;broken.castShadow=true;g.add(broken);
  for(let i=0;i<8;i++){const d=new THREE.Mesh(new THREE.DodecahedronGeometry(THREE.MathUtils.randFloat(.25,.8),0),mat(color,.98));d.position.set(THREE.MathUtils.randFloat(-5,6),.25,THREE.MathUtils.randFloat(-3,5));d.scale.y=.55;d.rotation.set(Math.random(),Math.random(),Math.random());d.castShadow=true;g.add(d);}
  g.position.set(x,0,z);g.rotation.y=rot;return addWorldObstacle(g,x,z,7.5);
}
function addRadarTower(x,z){
  const g=new THREE.Group(), steel=mat(0x414d4d,.65,.45), antenna=mat(0x7e8a82,.55,.4);
  for(const sx of [-1,1])for(const sz of [-1,1]){const leg=new THREE.Mesh(new THREE.CylinderGeometry(.11,.18,12,8),steel);leg.position.set(sx*1.6,6,sz*1.6);leg.rotation.z=sx*.11;leg.castShadow=true;g.add(leg);}
  for(let y=1;y<12;y+=2){const beam=new THREE.Mesh(new THREE.BoxGeometry(3.5,.13,3.5),steel);beam.position.y=y;g.add(beam);}
  const mast=new THREE.Mesh(new THREE.CylinderGeometry(.12,.18,3.5,10),antenna);mast.position.y=13.3;g.add(mast);
  const dish=new THREE.Mesh(new THREE.SphereGeometry(1.6,16,10,0,Math.PI*2,0,Math.PI/2),mat(0x9ba7a2,.45,.35));dish.position.set(0,11.5,.1);dish.rotation.x=-Math.PI/2;g.add(dish);
  g.position.set(x,0,z);locationGroup.add(g);obstacles.push({x,z,r:3.2});
}
function makeSpawnTunnel(centerX,label,width=16,centerZ=138,themeKind='desert'){
  const g=new THREE.Group();
  const concrete=mat(themeKind==='night'?0x39464c:themeKind==='snow'?0x9aa6a5:0x62665f,.96,.08),edge=mat(0x343d3c,.8,.18),inner=mat(0x121a1e,1,0);
  const depth=30;
  const left=new THREE.Mesh(new THREE.BoxGeometry(.9,6.6,depth),concrete);left.position.set(-width/2,3.3,0);left.castShadow=true;left.receiveShadow=true;g.add(left);
  const right=left.clone();right.position.x=width/2;g.add(right);
  const roof=new THREE.Mesh(new THREE.BoxGeometry(width+1,1,depth),concrete);roof.position.set(0,6.55,0);roof.castShadow=true;roof.receiveShadow=true;g.add(roof);
  const darkBack=new THREE.Mesh(new THREE.PlaneGeometry(width-1,5.5),inner);darkBack.position.set(0,2.8,depth/2-.2);g.add(darkBack);
  const lintel=new THREE.Mesh(new THREE.BoxGeometry(width+2,.9,1.7),edge);lintel.position.set(0,6.2,-depth/2);lintel.castShadow=true;g.add(lintel);
  for(const side of [-1,1]){
    const post=new THREE.Mesh(new THREE.BoxGeometry(1.25,6.4,1.4),edge);post.position.set(side*(width/2-.1),3.2,-depth/2);post.castShadow=true;g.add(post);
    for(let j=0;j<4;j++){const rib=new THREE.Mesh(new THREE.BoxGeometry(.22,5.8,.34),edge);rib.position.set(side*(width/2-.72),3,-depth/2+3+j*5.5);g.add(rib);}
    const lamp=new THREE.Mesh(new THREE.BoxGeometry(.22,.18,1.5),new THREE.MeshStandardMaterial({color:0xffba65,emissive:0xff7a28,emissiveIntensity:2.2}));lamp.position.set(side*(width/2-.82),5.45,-depth/2-.15);g.add(lamp);
  }
  const floor=new THREE.Mesh(new THREE.BoxGeometry(width-1,.14,depth),mat(0x4e5149,1,0));floor.position.y=.02;g.add(floor);
  const signCanvas=document.createElement('canvas');signCanvas.width=512;signCanvas.height=128;const ctx=signCanvas.getContext('2d');ctx.fillStyle='#202a2a';ctx.fillRect(0,0,512,128);ctx.fillStyle='#d9f36a';ctx.font='bold 48px Arial';ctx.textAlign='center';ctx.fillText(label,256,82);
  const signTex=new THREE.CanvasTexture(signCanvas);signTex.colorSpace=THREE.SRGBColorSpace;
  const sign=new THREE.Mesh(new THREE.PlaneGeometry(width*.72,1.8),new THREE.MeshBasicMaterial({map:signTex,side:THREE.DoubleSide}));sign.position.set(0,5.1,-depth/2-.92);g.add(sign);
  g.position.set(centerX,0,centerZ);locationGroup.add(g);
  const road=new THREE.Mesh(new THREE.PlaneGeometry(width*.78,120),new THREE.MeshStandardMaterial({color:themeKind==='night'?0x343d42:0x777363,roughness:1}));road.rotation.x=-Math.PI/2;road.position.set(centerX,.035,centerZ-74);locationGroup.add(road);
  const edgeLine= new THREE.Mesh(new THREE.BoxGeometry(.14,.025,118),new THREE.MeshBasicMaterial({color:0xd8d39c,transparent:true,opacity:.38}));edgeLine.position.set(centerX,.055,centerZ-74);locationGroup.add(edgeLine);
}
function buildMissionLocation(data,index){
  locationGroup.traverse(obj=>{if(obj.geometry)obj.geometry.dispose();if(obj.material){const materials=Array.isArray(obj.material)?obj.material:[obj.material];for(const material of materials){if(material.map)material.map.dispose();material.dispose();}}});
  locationGroup.clear();obstacles.length=0;
  const theme=locationThemes[index]||locationThemes[0];
  scene.background=new THREE.Color(theme.sky);scene.fog=new THREE.FogExp2(theme.fog,theme.density);
  groundMat.color.setHex(theme.ground);sun.color.setHex(theme.sun);sun.intensity=theme.intensity;
  hemiLight.color.setHex(theme.kind==='night'?0x9eb8d5:0xe8f3ff);hemiLight.groundColor.setHex(theme.kind==='forest'?0x314537:theme.kind==='snow'?0x64747c:0x4c4633);
  fillLight.intensity=theme.kind==='night'?.9:.65;
  const patchMat=mat(theme.kind==='snow'?0xb9c4c5:theme.kind==='forest'?0x4d654b:0x777550,1);
  for(let i=0;i<46;i++){
    const patch=new THREE.Mesh(new THREE.CircleGeometry(THREE.MathUtils.randFloat(2,8),9),patchMat);patch.rotation.x=-Math.PI/2;
    patch.position.set(THREE.MathUtils.randFloatSpread(150),.012,THREE.MathUtils.randFloat(-115,170));patch.scale.y=THREE.MathUtils.randFloat(.35,.8);locationGroup.add(patch);
  }
  // Keep the central convoy route clear; scenery and collision objects line both shoulders.
  for(let side of [-1,1]){
    for(let i=0;i<9;i++){
      const z=-85+i*25+THREE.MathUtils.randFloat(-5,5),x=side*THREE.MathUtils.randFloat(37,54);
      if(theme.kind==='forest')addPine(x,z,THREE.MathUtils.randFloat(.9,1.7),0x3f5b43,false);
      else if(theme.kind==='snow')addPine(x,z,THREE.MathUtils.randFloat(.8,1.45),0x53695e,true);
      else if(['urban','industrial','fortress','night'].includes(theme.kind))addBuilding(x,z,THREE.MathUtils.randFloat(8,15),THREE.MathUtils.randFloat(5,12),THREE.MathUtils.randFloat(8,13),theme.kind==='night'?0x3b464a:0x686f6d,theme.kind==='night');
      else if(theme.kind==='river')addRuin(x,z,side*.12,0x6d716c);
      else addRock(x,z,THREE.MathUtils.randFloat(2,5),theme.kind==='dusk'?0x61594f:0x777365);
    }
  }
  // Signature landmarks make each round visually recognizable at a glance.
  if(theme.kind==='desert'||theme.kind==='badlands'){
    for(let side of [-1,1])for(let i=0;i<4;i++)addRock(side*(42+i*4),-20+i*38,THREE.MathUtils.randFloat(4,8),0x9b7952);
    addRuin(-48,42,.2,0x8b775e);addRuin(48,83,-.25,0x85715b);
  }else if(theme.kind==='urban'){
    addBuilding(-39,25,19,15,13,0x626c6b);addBuilding(42,68,17,12,16,0x7a7770);addBuilding(-46,115,14,9,12,0x696e6b);
  }else if(theme.kind==='industrial'){
    addBuilding(-43,20,22,9,18,0x5c6667);addBuilding(45,74,20,11,16,0x687171);addRadarTower(48,112);
  }else if(theme.kind==='river'){
    const water=new THREE.Mesh(new THREE.PlaneGeometry(210,18),new THREE.MeshStandardMaterial({color:0x526e70,metalness:.25,roughness:.25,transparent:true,opacity:.82}));water.rotation.x=-Math.PI/2;water.position.set(0,.055,75);locationGroup.add(water);
    for(let side of [-1,1]){const bank=new THREE.Mesh(new THREE.BoxGeometry(3,1.6,18),mat(0x77776c));bank.position.set(side*108,.8,75);locationGroup.add(bank);}
    const bridge=new THREE.Mesh(new THREE.BoxGeometry(46,.22,19),mat(0x696e6a,.9,.2));bridge.position.set(0,.16,75);bridge.receiveShadow=true;locationGroup.add(bridge);
  }else if(theme.kind==='forest'){
    for(let side of [-1,1])for(let i=0;i<5;i++)addPine(side*THREE.MathUtils.randFloat(28,40),-65+i*42,THREE.MathUtils.randFloat(1.5,2.3),0x304a38);
  }else if(theme.kind==='highland'){
    addRadarTower(-43,68);for(let side of [-1,1])for(let i=0;i<5;i++)addRock(side*(36+i*4),-45+i*40,THREE.MathUtils.randFloat(5,10),0x77786f);
  }else if(theme.kind==='fortress'){
    for(let side of [-1,1]){const wall=new THREE.Mesh(new THREE.BoxGeometry(5,9,175),mat(0x465252,.9,.25));wall.position.set(side*42,4.5,35);wall.castShadow=true;locationGroup.add(wall);for(let i=0;i<7;i++){const tower=new THREE.Mesh(new THREE.BoxGeometry(8,13,9),mat(0x505a58,.86,.2));tower.position.set(side*42,6.5,-45+i*26);tower.castShadow=true;locationGroup.add(tower);}}
  }else if(theme.kind==='dusk'){
    addRuin(-43,10,.12,0x68574b);addRuin(43,80,-.18,0x5d5047);for(let i=0;i<16;i++)addRock(THREE.MathUtils.randFloatSpread(90),THREE.MathUtils.randFloat(-70,140),THREE.MathUtils.randFloat(1,3),0x514b45);
  }else if(theme.kind==='night'){
    addBuilding(-42,24,23,13,18,0x39464b,true);addBuilding(43,82,25,15,18,0x35434a,true);addRadarTower(46,120);
    for(let side of [-1,1]){const beam=new THREE.Mesh(new THREE.BoxGeometry(.35,20,.35),mat(0x28353c,.5,.6));beam.position.set(side*31,10,30);locationGroup.add(beam);const lamp=new THREE.PointLight(0x9ab9ff,8,38);lamp.position.set(side*31,18,30);locationGroup.add(lamp);}
  }
  // Three fortified entrances stand directly ahead. Each queued enemy drives out toward the player.
  const tunnelZ=138;
  makeSpawnTunnel(spawnLanes[0],'ВЫХОД A',16,tunnelZ,theme.kind);
  makeSpawnTunnel(spawnLanes[1],'ВЫХОД B',18,tunnelZ,theme.kind);
  makeSpawnTunnel(spawnLanes[2],'ВЫХОД C',16,tunnelZ,theme.kind);
  // Distant silhouettes and thin cloud banks vary with the location lighting.
  const cloudMat=new THREE.MeshStandardMaterial({color:theme.kind==='night'?0x52616d:0xe6e1d1,roughness:1,transparent:true,opacity:theme.kind==='night'?.12:.19});
  for(let i=0;i<7;i++){const cloud=new THREE.Mesh(new THREE.SphereGeometry(THREE.MathUtils.randFloat(8,14),14,9),cloudMat);cloud.scale.set(2,.2,.65);cloud.position.set(THREE.MathUtils.randFloatSpread(190),THREE.MathUtils.randFloat(35,55),THREE.MathUtils.randFloat(-100,150));locationGroup.add(cloud);}
  showToast(`НОВАЯ ЛОКАЦИЯ · ${data.location||theme.name}`);
}

function makeTank({ color = 0x647b54, enemy = false, boss = false, variant = 'assault' } = {}) {
  const root = new THREE.Group();
  // Each track is built from separate tread links so it can visibly circulate while the tank moves.
  const trackSets = [];
  const bodyMat = mat(color, .62, .24);
  const darkMat = mat(0x252d2a, .72, .2);
  const trackMat = mat(0x202725, .96, .08);
  const metalMat = mat(enemy ? 0x665448 : 0x9ba58b, .42, .55);
  const detailMat = mat(enemy ? 0x493b35 : 0x424d3e, .7, .35);
  const glowMat = new THREE.MeshStandardMaterial({color:0xd7f0bd,emissive:0x94c77d,emissiveIntensity:1.7,roughness:.25});

  const hullWidth = variant==='heavy' ? 3.65 : variant==='scout' ? 2.82 : 3.15;
  const hullLength = variant==='heavy' ? 4.75 : variant==='scout' ? 3.9 : 4.3;
  const hullHeight = variant==='heavy' ? .98 : variant==='scout' ? .72 : .82;
  const hull = new THREE.Mesh(new THREE.BoxGeometry(hullWidth, hullHeight, hullLength), bodyMat);
  hull.position.y = variant==='scout' ? .99 : 1.05; hull.castShadow = true; hull.receiveShadow = true; root.add(hull);
  const front = new THREE.Mesh(new THREE.BoxGeometry(2.8, .28, 1.0), metalMat);
  front.position.set(0, 1.52, 1.32); front.rotation.x = -.12; front.castShadow=true; root.add(front);
  const glacis = new THREE.Mesh(new THREE.BoxGeometry(2.55,.22,.85),detailMat);glacis.position.set(0,1.68,1.38);glacis.rotation.x=-.2;glacis.castShadow=true;root.add(glacis);
  for(let i=0;i<4;i++){const stripe=new THREE.Mesh(new THREE.BoxGeometry(.24,.035,2.1),mat(enemy?0x51493e:0x4d5b43,.9));stripe.position.set(-.92+i*.61,1.47,-.15);root.add(stripe);}
  for (const side of [-1, 1]) {
    const track = new THREE.Mesh(new THREE.BoxGeometry(.62, 1.0, 4.65), trackMat);
    track.position.set(side * 1.77, .82, 0); track.castShadow = true; root.add(track);
    const sideWheels = [];
    for (let j = 0; j < 6; j++) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(.34, .34, .17, 18), mat(0x596058, .72, .34));
      wheel.rotation.z = Math.PI / 2; wheel.position.set(side * 2.1, .72, -1.68 + j * .67); wheel.castShadow=true; root.add(wheel);
      sideWheels.push(wheel);
      const hub=new THREE.Mesh(new THREE.CylinderGeometry(.13,.13,.19,12),metalMat);hub.rotation.z=Math.PI/2;hub.position.set(side*2.2,.72,-1.68+j*.67);root.add(hub);
    }
    // Rounded-rectangle path around the road wheels. Links move around this path as the tank drives.
    const path = [];
    const pathSteps = 24;
    for(let i=0;i<=pathSteps;i++) path.push({y:1.27,z:-1.68+3.36*i/pathSteps});
    for(let i=1;i<=20;i++){const a=Math.PI*i/20;path.push({y:.72+.55*Math.cos(a),z:1.68+.55*Math.sin(a)});}
    for(let i=1;i<=pathSteps;i++) path.push({y:.17,z:1.68-3.36*i/pathSteps});
    for(let i=1;i<=20;i++){const a=Math.PI+Math.PI*i/20;path.push({y:.72+.55*Math.cos(a),z:-1.68+.55*Math.sin(a)});}
    const cumulative=[0];let trackLength=0;
    for(let i=0;i<path.length;i++){
      const a=path[i],b=path[(i+1)%path.length];
      trackLength+=Math.hypot(b.y-a.y,b.z-a.z);cumulative.push(trackLength);
    }
    const sampleTrack=(distance)=>{
      let d=((distance%trackLength)+trackLength)%trackLength;
      let idx=0;while(idx<cumulative.length-2&&cumulative[idx+1]<d)idx++;
      const a=path[idx],b=path[(idx+1)%path.length],span=Math.max(.0001,cumulative[idx+1]-cumulative[idx]);
      const t=(d-cumulative[idx])/span;
      const dy=b.y-a.y,dz=b.z-a.z;
      return {y:a.y+dy*t,z:a.z+dz*t,angle:Math.atan2(-dy,dz)};
    };
    const links=[];const linkCount=32;
    const linkMatA=mat(enemy?0x292b29:0x303631,.9,.22);
    const linkMatB=mat(enemy?0x353632:0x3c423b,.92,.2);
    for(let j=0;j<linkCount;j++){
      const link=new THREE.Mesh(new THREE.BoxGeometry(.14,.13,.285),j%2?linkMatA:linkMatB);
      link.castShadow=true;link.receiveShadow=true;root.add(link);links.push(link);
      const sample=sampleTrack(j*trackLength/linkCount);
      link.position.set(side*2.19,sample.y,sample.z);link.rotation.x=sample.angle;
    }
    trackSets.push({side,links,wheels:sideWheels,trackLength,sampleTrack,phase:0});
    const sideArmor=new THREE.Mesh(new THREE.BoxGeometry(.16,.34,3.45),bodyMat);sideArmor.position.set(side*2.08,1.32,0);sideArmor.castShadow=true;root.add(sideArmor);
  }
  const turretGroup = new THREE.Group(); turretGroup.position.y = 1.68; root.add(turretGroup);
  const turretTop = boss?1.25:variant==='heavy'?1.18:variant==='scout'?.78:.92;
  const turretBottom = boss?1.42:variant==='heavy'?1.34:variant==='scout'?.95:1.13;
  const turretHeight = boss?1.02:variant==='heavy'?.92:variant==='scout'?.62:.72;
  const turretMesh = new THREE.Mesh(new THREE.CylinderGeometry(turretTop,turretBottom,turretHeight,variant==='heavy'?8:variant==='scout'?10:12), bodyMat);
  turretMesh.position.y = .24; turretMesh.castShadow = true; turretMesh.receiveShadow=true; turretGroup.add(turretMesh);
  const turretRing=new THREE.Mesh(new THREE.TorusGeometry(boss?1.23:.98,.09,8,24),detailMat);turretRing.rotation.x=Math.PI/2;turretRing.position.y=-.12;turretGroup.add(turretRing);
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(.34, .4, .12, 8), metalMat);
  hatch.position.set(-.35, .66, -.12); turretGroup.add(hatch);
  const gunPivot = new THREE.Group(); gunPivot.position.set(0, .32, .7); turretGroup.add(gunPivot);
  const gun = new THREE.Mesh(new THREE.CylinderGeometry(boss?.19:.14, boss?.27:.2, boss?3.5:2.9, 16), darkMat);
  gun.rotation.x = Math.PI / 2; gun.position.z = boss?1.65:1.38; gun.castShadow = true; gunPivot.add(gun);
  const barrelBand=new THREE.Mesh(new THREE.CylinderGeometry(boss?.28:.21,boss?.28:.21,.16,16),metalMat);barrelBand.rotation.x=Math.PI/2;barrelBand.position.z=boss?2.9:2.55;gunPivot.add(barrelBand);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(boss?.31:.22, boss?.31:.22, .22, 16), metalMat);
  muzzle.rotation.x = Math.PI / 2; muzzle.position.z = boss?3.3:2.78; gunPivot.add(muzzle);
  const headL=new THREE.Mesh(new THREE.SphereGeometry(.12,12,8),glowMat);headL.position.set(-1.08,1.48,2.05);root.add(headL);const headR=headL.clone();headR.position.x=1.08;root.add(headR);
  const antenna=new THREE.Mesh(new THREE.CylinderGeometry(.025,.035,2.15,7),darkMat);antenna.position.set(-1.25,2.25,-1.55);antenna.rotation.z=-.08;root.add(antenna);
  const optics=new THREE.Mesh(new THREE.BoxGeometry(.52,.18,.35),detailMat);optics.position.set(.45,2.18,-.35);optics.castShadow=true;root.add(optics);
  for(let side of [-1,1]){const exhaust=new THREE.Mesh(new THREE.CylinderGeometry(.13,.16,.72,10),detailMat);exhaust.rotation.x=Math.PI/2;exhaust.position.set(side*1.05,1.55,-1.75);root.add(exhaust);}
  if(boss){for(let side of [-1,1]){const armor=new THREE.Mesh(new THREE.BoxGeometry(.34,.8,2.45),detailMat);armor.position.set(side*1.92,1.38,-.15);armor.rotation.z=side*.08;armor.castShadow=true;root.add(armor);}const bossMark=new THREE.Mesh(new THREE.BoxGeometry(1.1,.14,.12),mat(0xff8b55,.4,.25));bossMark.position.set(0,2.48,-.75);root.add(bossMark);}
  if(variant==='heavy'){
    const dozer=new THREE.Mesh(new THREE.BoxGeometry(3.05,.6,.42),metalMat);dozer.position.set(0,.91,2.18);dozer.rotation.x=-.08;dozer.castShadow=true;root.add(dozer);
    for(const side of [-1,1]){const cheek=new THREE.Mesh(new THREE.BoxGeometry(.42,.82,1.55),detailMat);cheek.position.set(side*1.18,2.13,.83);cheek.rotation.z=side*.12;cheek.castShadow=true;turretGroup.add(cheek);const pod=new THREE.Mesh(new THREE.BoxGeometry(.42,.66,1.3),bodyMat);pod.position.set(side*2.02,1.28,-.35);pod.castShadow=true;root.add(pod);}
  }else if(variant==='scout'){
    for(const side of [-1,1]){const fender=new THREE.Mesh(new THREE.BoxGeometry(.18,.22,3.25),metalMat);fender.position.set(side*1.84,1.28,-.05);root.add(fender);const can=new THREE.Mesh(new THREE.BoxGeometry(.48,.46,.45),detailMat);can.position.set(side*1.05,1.55,-1.65);root.add(can);}
  }else{
    for(const side of [-1,1]){const cheek=new THREE.Mesh(new THREE.BoxGeometry(.25,.48,1.2),detailMat);cheek.position.set(side*1.0,2.03,.9);cheek.rotation.z=side*.1;turretGroup.add(cheek);}
  }
  // Extra visual tank dressing: segmented skirts, bolts, storage, optics and exhaust grills.
  for(const side of [-1,1]){
    for(let j=0;j<5;j++){
      const panel=new THREE.Mesh(new THREE.BoxGeometry(.13,.42,.62),enemy?mat(0x5a4b3d,.88):mat(0x53634a,.88));
      panel.position.set(side*2.18,1.18,-1.28+j*.64);panel.castShadow=true;root.add(panel);
      for(const zoff of [-.22,.22]){const bolt=new THREE.Mesh(new THREE.SphereGeometry(.055,8,6),metalMat);bolt.position.set(side*2.255,1.27,-1.28+j*.64+zoff);root.add(bolt);}
    }
    const stowage=new THREE.Mesh(new THREE.BoxGeometry(.48,.52,.9),detailMat);stowage.position.set(side*1.72,1.55,-1.28);stowage.castShadow=true;root.add(stowage);
    const smokeRack=new THREE.Mesh(new THREE.BoxGeometry(.34,.3,.8),darkMat);smokeRack.position.set(side*.98,2.14,-.12);smokeRack.rotation.z=side*.12;root.add(smokeRack);
    for(let k=0;k<3;k++){const tube=new THREE.Mesh(new THREE.CylinderGeometry(.075,.075,.42,10),metalMat);tube.rotation.x=Math.PI/2;tube.position.set(side*(.86+k*.12),2.15,-.12-k*.17);root.add(tube);}
  }
  const turretCheekL=new THREE.Mesh(new THREE.BoxGeometry(.48,.52,1.16),metalMat);turretCheekL.position.set(-.92,.42,.65);turretCheekL.rotation.z=-.14;turretCheekL.castShadow=true;turretGroup.add(turretCheekL);
  const turretCheekR=turretCheekL.clone();turretCheekR.position.x=.92;turretCheekR.rotation.z=.14;turretGroup.add(turretCheekR);
  for(let i=0;i<3;i++){const vent=new THREE.Mesh(new THREE.BoxGeometry(.22,.045,.62),darkMat);vent.position.set(-.55+i*.55,1.48,-1.72);root.add(vent);}
  const frontLampMat=new THREE.MeshStandardMaterial({color:0xf5e6b7,emissive:0xffcf83,emissiveIntensity:.65});
  for(const side of [-1,1]){const lamp=new THREE.Mesh(new THREE.CylinderGeometry(.16,.16,.12,12),frontLampMat);lamp.rotation.x=Math.PI/2;lamp.position.set(side*1.18,1.44,2.17);root.add(lamp);const guard=new THREE.Mesh(new THREE.BoxGeometry(.38,.08,.12),darkMat);guard.position.set(side*1.18,1.62,2.16);root.add(guard);}
  const rearBox=new THREE.Mesh(new THREE.BoxGeometry(1.45,.56,.85),detailMat);rearBox.position.set(0,1.55,-2.12);rearBox.castShadow=true;root.add(rearBox);
  const rearLid=new THREE.Mesh(new THREE.BoxGeometry(1.5,.1,.9),metalMat);rearLid.position.set(0,1.87,-2.12);root.add(rearLid);
  const marker = new THREE.Mesh(new THREE.BoxGeometry(boss?2.15:1.5, .12, .18), mat(enemy ? 0xff9b54 : 0xd9f36a, .4, .1));
  marker.position.set(0, .1, -1.65); root.add(marker);
  const presetScale = tankPresets[variant]?.scale || [1,1,1];
  root.scale.set(presetScale[0],presetScale[1],presetScale[2]);
  root.userData = { turretGroup, gunPivot, enemy, hull, boss, variant, trackSets, trackMotion:null };
  return root;
}

// Move each tread link around its loop. Differential motion makes the two tracks
// run at different speeds while the hull pivots, and the road wheels roll with them.
function animateTankTracks(tank) {
  const data=tank?.userData;
  if(!data?.trackSets?.length)return;
  const pos=tank.position;
  if(!data.trackMotion){data.trackMotion={x:pos.x,z:pos.z,yaw:tank.rotation.y};return;}
  const last=data.trackMotion;
  const dx=pos.x-last.x,dz=pos.z-last.z;
  const yawDelta=Math.atan2(Math.sin(tank.rotation.y-last.yaw),Math.cos(tank.rotation.y-last.yaw));
  const forwardDistance=dx*Math.sin(tank.rotation.y)+dz*Math.cos(tank.rotation.y);
  for(const set of data.trackSets){
    const travel=forwardDistance-set.side*yawDelta*2.05;
    // On the upper run the links travel opposite to the tank's forward motion.
    set.phase-=travel;
    const spacing=set.trackLength/set.links.length;
    for(let i=0;i<set.links.length;i++){
      const sample=set.sampleTrack(i*spacing+set.phase);
      const link=set.links[i];
      link.position.y=sample.y;link.position.z=sample.z;link.rotation.x=sample.angle;
    }
    const wheelSpin=travel/.34;
    for(const wheel of set.wheels)wheel.rotation.x+=wheelSpin;
  }
  data.trackMotion.x=pos.x;data.trackMotion.z=pos.z;data.trackMotion.yaw=tank.rotation.y;
}

// Fine airborne dust catches the light and gives the arena a more cinematic depth.
const dustCount=420,dustPositions=new Float32Array(dustCount*3);
for(let i=0;i<dustCount;i++){dustPositions[i*3]=THREE.MathUtils.randFloatSpread(180);dustPositions[i*3+1]=THREE.MathUtils.randFloat(.3,13);dustPositions[i*3+2]=THREE.MathUtils.randFloatSpread(180);}
const dustGeo=new THREE.BufferGeometry();dustGeo.setAttribute('position',new THREE.BufferAttribute(dustPositions,3));
const dustMat=new THREE.PointsMaterial({color:0xe7d8b2,size:.13,transparent:true,opacity:.32,depthWrite:false,sizeAttenuation:true});
const dust=new THREE.Points(dustGeo,dustMat);scene.add(dust);
function updateDust(dt){const a=dust.geometry.attributes.position;for(let i=0;i<dustCount;i++){let y=a.array[i*3+1];y+=dt*(.3+(i%4)*.08);if(y>14)y=.2;a.array[i*3+1]=y;a.array[i*3]+=.025*dt;}a.needsUpdate=true;}

player = makeTank({ color: selectedTank.color, variant:selectedTank.id });
player.position.set(0, 0, 0); scene.add(player);
turret = player.userData.turretGroup; barrel = player.userData.gunPivot;
const moduleVisuals = {};
function createModuleVisuals(){
  const armor = new THREE.Group();
  const armorMat = mat(0x59664f,.58,.32);
  for(const side of [-1,1]){
    const plate=new THREE.Mesh(new THREE.BoxGeometry(.18,.48,2.55),armorMat);
    plate.position.set(side*2.17,1.38,-.12);plate.castShadow=true;plate.receiveShadow=true;armor.add(plate);
    const bolts=new THREE.Mesh(new THREE.BoxGeometry(.2,.08,1.9),mat(0x303a32,.6,.45));
    bolts.position.set(side*2.18,1.66,-.12);armor.add(bolts);
  }
  player.add(armor);moduleVisuals.armor=armor;
  const engine = new THREE.Group();
  for(const side of [-1,1]){
    const pipe=new THREE.Mesh(new THREE.CylinderGeometry(.13,.17,.72,12),mat(0x343b37,.5,.62));
    pipe.position.set(side*.92,1.66,-1.78);pipe.rotation.z=.12;pipe.castShadow=true;engine.add(pipe);
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(.18,.18,.1,12),mat(0x1d2523,.6,.4));cap.position.set(side*.92,2.04,-1.78);engine.add(cap);
  }
  player.add(engine);moduleVisuals.engine=engine;
  const loader = new THREE.Group();
  const bustle=new THREE.Mesh(new THREE.BoxGeometry(1.7,.48,.78),mat(0x53604b,.72,.22));bustle.position.set(0,.38,-1.12);bustle.castShadow=true;loader.add(bustle);
  for(let i=-1;i<=1;i++){const latch=new THREE.Mesh(new THREE.BoxGeometry(.22,.12,.16),mat(0x2c352f,.5,.55));latch.position.set(i*.48,.66,-1.12);loader.add(latch);}
  turret.add(loader);moduleVisuals.loader=loader;
  const cannon = new THREE.Group();
  const sleeve=new THREE.Mesh(new THREE.CylinderGeometry(.22,.22,.9,16),mat(0x59665a,.4,.65));sleeve.rotation.x=Math.PI/2;sleeve.position.z=2.12;sleeve.castShadow=true;cannon.add(sleeve);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(.235,.045,8,18),mat(0x9da78e,.35,.7));ring.rotation.x=Math.PI/2;ring.position.z=2.58;cannon.add(ring);
  barrel.add(cannon);moduleVisuals.cannon=cannon;
  const ammo = new THREE.Group();
  const crateMat=mat(0x555d43,.76,.15);
  for(const side of [-1,1]){const box=new THREE.Mesh(new THREE.BoxGeometry(.72,.52,.84),crateMat);box.position.set(side*1.25,1.48,-1.65);box.castShadow=true;ammo.add(box);}
  player.add(ammo);moduleVisuals.ammo=ammo;
  const repair = new THREE.Group();
  const toolbox=new THREE.Mesh(new THREE.BoxGeometry(.78,.38,.64),mat(0x8a7147,.72,.18));toolbox.position.set(-1.12,1.75,-1.03);toolbox.castShadow=true;repair.add(toolbox);
  const crossV=new THREE.Mesh(new THREE.BoxGeometry(.42,.06,.07),mat(0xd9f36a,.6,.1));crossV.position.set(-1.12,1.96,-1.03);repair.add(crossV);
  player.add(repair);moduleVisuals.repair=repair;
  const stabilizer = new THREE.Group();
  const optic=new THREE.Mesh(new THREE.CylinderGeometry(.2,.24,.28,12),mat(0x33423e,.42,.62));optic.position.set(.58,.64,-.48);stabilizer.add(optic);
  const lens=new THREE.Mesh(new THREE.SphereGeometry(.12,12,8),new THREE.MeshStandardMaterial({color:0x8ed6ca,emissive:0x367d70,emissiveIntensity:.65,metalness:.3,roughness:.2}));lens.position.set(.58,.78,-.48);stabilizer.add(lens);
  turret.add(stabilizer);moduleVisuals.stabilizer=stabilizer;
}
function applyModuleVisuals(){ for(const [id,group] of Object.entries(moduleVisuals)) group.visible=moduleLevels[id]>0; }
createModuleVisuals();applyModuleVisuals();
function configurePlayerTank(id){
  selectedTank=tankPresets[id]||tankPresets.assault;
  if(player)scene.remove(player);
  player=makeTank({color:selectedTank.color,variant:selectedTank.id});
  player.position.set(0,0,0);scene.add(player);
  turret=player.userData.turretGroup;barrel=player.userData.gunPivot;
  for(const key of Object.keys(moduleVisuals))delete moduleVisuals[key];
  createModuleVisuals();applyModuleVisuals();
  health=getMaxHealth();ammoInMag=getMaxAmmo();reloadTimer=0;playerSpeed=0;
  $('vehicle-name').textContent=selectedTank.name;
  $('speed-value').textContent=`${selectedTank.className} · 0 КМ/Ч`;
  updateHud();
}

// Small fictional patrol aircraft fly above the arena and trigger clearly marked arcade air raids.
function metalMatForPlane(){return mat(0x9ba8a7,.35,.72);}
function makeAircraft(color=0x596a68){
  const g=new THREE.Group(), paint=mat(color,.58,.28), trim=mat(0x273437,.55,.35), glass=new THREE.MeshStandardMaterial({color:0x8db4bd,metalness:.55,roughness:.18,transparent:true,opacity:.82});
  const body=new THREE.Mesh(new THREE.CylinderGeometry(.42,.55,6.4,14),paint);body.rotation.x=Math.PI/2;body.castShadow=true;g.add(body);
  const nose=new THREE.Mesh(new THREE.ConeGeometry(.48,1.25,14),trim);nose.rotation.x=-Math.PI/2;nose.position.z=3.55;g.add(nose);
  const propeller=new THREE.Group();propeller.position.z=4.08;
  const propHub=new THREE.Mesh(new THREE.SphereGeometry(.2,12,10),mat(0xaeb5ad,.35,.72));propeller.add(propHub);
  const bladeTop=new THREE.Mesh(new THREE.BoxGeometry(.19,1.23,.12),trim);bladeTop.position.y=.66;bladeTop.castShadow=true;propeller.add(bladeTop);
  const bladeBottom=bladeTop.clone();bladeBottom.position.y=-.66;bladeBottom.rotation.z=Math.PI;propeller.add(bladeBottom);
  const propCap=new THREE.Mesh(new THREE.ConeGeometry(.18,.46,12),metalMatForPlane());
  propCap.rotation.x=Math.PI/2;propCap.position.z=.25;propeller.add(propCap);
  g.add(propeller);g.userData.propeller=propeller;
  const wing=new THREE.Mesh(new THREE.BoxGeometry(12,.22,2.05),paint);wing.position.y=.04;wing.castShadow=true;g.add(wing);
  const rearWing=new THREE.Mesh(new THREE.BoxGeometry(4.8,.16,1.05),paint);rearWing.position.set(0,.22,-2.35);g.add(rearWing);
  const fin=new THREE.Mesh(new THREE.BoxGeometry(.22,1.3,1.45),paint);fin.position.set(0,.75,-2.55);g.add(fin);
  const cockpit=new THREE.Mesh(new THREE.SphereGeometry(.58,14,10),glass);cockpit.scale.set(.72,.7,1.2);cockpit.position.set(0,.48,.55);g.add(cockpit);
  for(const side of [-1,1]){
    const pod=new THREE.Mesh(new THREE.BoxGeometry(.42,.32,1.35),trim);pod.position.set(side*3.4,-.12,-.05);g.add(pod);
    const light=new THREE.Mesh(new THREE.SphereGeometry(.12,8,6),new THREE.MeshBasicMaterial({color:side===-1?0xff4545:0x48d9ff}));light.position.set(side*5.7,-.02,0);g.add(light);
    const nacelle=new THREE.Mesh(new THREE.CylinderGeometry(.25,.32,1.35,14),trim);nacelle.rotation.x=Math.PI/2;nacelle.position.set(side*.78,-.12,-2.42);nacelle.castShadow=true;g.add(nacelle);
    const nozzle=new THREE.Mesh(new THREE.CylinderGeometry(.19,.23,.22,14),mat(0x101719,.45,.65));nozzle.rotation.x=Math.PI/2;nozzle.position.set(side*.78,-.12,-3.19);g.add(nozzle);
    const exhaust=new THREE.Mesh(new THREE.CircleGeometry(.16,16),new THREE.MeshBasicMaterial({color:0x78b8ca,transparent:true,opacity:.62}));exhaust.position.set(side*.78,-.12,-3.31);g.add(exhaust);
    const panelLine=new THREE.Mesh(new THREE.BoxGeometry(3.35,.025,.035),mat(0x303b3b,.78,.18));panelLine.position.set(side*2.05,.17,.08);g.add(panelLine);
  }
  const antenna=new THREE.Mesh(new THREE.CylinderGeometry(.025,.035,.72,6),trim);antenna.position.set(0,.73,-1.55);g.add(antenna);
  g.traverse(o=>{if(o.isMesh)o.castShadow=true;});scene.add(g);return g;
}
aircraft.push({group:makeAircraft(0x596a68),phase:0.4,speed:.22,radius:92});
aircraft.push({group:makeAircraft(0x77715e),phase:Math.PI+0.4,speed:.19,radius:82});
function updateAircraft(dt){
  for(const a of aircraft){a.phase+=dt*a.speed;const ph=a.phase;const x=Math.sin(ph)*a.radius;const z=13+Math.cos(ph)*36;const dx=Math.cos(ph)*a.radius*a.speed;const dz=-Math.sin(ph)*36*a.speed;a.group.position.set(x,30+Math.sin(ph*2)*2.2,z);a.group.rotation.y=Math.atan2(dx,dz);a.group.rotation.z=-Math.sin(ph)*.09;if(a.group.userData.propeller)a.group.userData.propeller.rotation.z+=dt*42;}
}
function beginAirRaid(){
  if(!aircraft.length||ended)return;
  const plane=aircraft.reduce((best,a)=>{const d=Math.hypot(a.group.position.x-player.position.x,a.group.position.z-player.position.z);return !best||d<best.d?{a,d}:best;},null).a;
  const start=plane.group.position.clone();
  const target=new THREE.Vector3(THREE.MathUtils.clamp(player.position.x+THREE.MathUtils.randFloat(-5,5),-65,65),0,player.position.z+THREE.MathUtils.randFloat(-5,5));
  const bombMat=new THREE.MeshStandardMaterial({color:0x29302e,metalness:.55,roughness:.4,emissive:0x6e2a20,emissiveIntensity:.25});
  const bomb=new THREE.Mesh(new THREE.SphereGeometry(.48,14,10),bombMat);bomb.position.copy(start);scene.add(bomb);
  const fin=new THREE.Mesh(new THREE.ConeGeometry(.25,.72,8),mat(0x424a45,.5,.3));fin.position.y=.52;bomb.add(fin);
  const marker=new THREE.Mesh(new THREE.CircleGeometry(5.5,32),new THREE.MeshBasicMaterial({color:0xff563d,transparent:true,opacity:.22,depthWrite:false}));marker.rotation.x=-Math.PI/2;marker.position.set(target.x,.07,target.z);scene.add(marker);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(5.5,.13,8,48),new THREE.MeshBasicMaterial({color:0xff7955,transparent:true,opacity:.85}));ring.rotation.x=Math.PI/2;ring.position.set(target.x,.12,target.z);scene.add(ring);
  airBombs.push({mesh:bomb,marker,ring,start,target,time:2.75,maxTime:2.75});
  showToast('ВНИМАНИЕ · САМОЛЁТНЫЙ НАЛЁТ · СМОТРИ НА МАРКЕР');
}
function updateAirRaids(dt){
  airRaidTimer-=dt;if(airRaidTimer<=0){beginAirRaid();airRaidTimer=THREE.MathUtils.randFloat(21,29);}
  for(let i=airBombs.length-1;i>=0;i--){
    const b=airBombs[i];b.time-=dt;const t=THREE.MathUtils.clamp(1-b.time/b.maxTime,0,1);
    b.mesh.position.set(THREE.MathUtils.lerp(b.start.x,b.target.x,t),THREE.MathUtils.lerp(b.start.y,1.1,t*t),THREE.MathUtils.lerp(b.start.z,b.target.z,t));
    const pulse=.82+Math.sin(performance.now()*.018)*.16;b.marker.material.opacity=.18+pulse*.22;b.ring.scale.setScalar(.94+pulse*.08);
    if(b.time<=0){
      if(Math.hypot(player.position.x-b.target.x,player.position.z-b.target.z)<7.5)damagePlayer(19);
      addBurst(new THREE.Vector3(b.target.x,.6,b.target.z),0xff7147,4.2);
      showToast('ВОЗДУШНЫЙ УДАР · МАНЁВР УДАЛСЯ');
      scene.remove(b.mesh,b.marker,b.ring);airBombs.splice(i,1);
    }
  }
}

// Player-called arcade air support. The ground marker is projected from the
// in-game sightline; bomb travel is a stylized game animation, not real ballistics.
function createBombAimMarker(){
  const g=new THREE.Group();
  const disc=new THREE.Mesh(new THREE.CircleGeometry(5.2,40),new THREE.MeshBasicMaterial({color:0x9de2f3,transparent:true,opacity:.12,depthWrite:false}));
  disc.rotation.x=-Math.PI/2;disc.position.y=.055;g.add(disc);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(5.2,.13,8,48),new THREE.MeshBasicMaterial({color:0x9de2f3,transparent:true,opacity:.95}));
  ring.rotation.x=Math.PI/2;ring.position.y=.12;g.add(ring);
  const inner=new THREE.Mesh(new THREE.TorusGeometry(2.15,.075,6,36),new THREE.MeshBasicMaterial({color:0xd9f36a,transparent:true,opacity:.9}));
  inner.rotation.x=Math.PI/2;inner.position.y=.14;g.add(inner);
  for(const x of [-1,1])for(const z of [-1,1]){
    const tick=new THREE.Mesh(new THREE.BoxGeometry(.12,.08,1.05),new THREE.MeshBasicMaterial({color:0xd9f36a}));
    tick.position.set(x*1.0,.16,z*2.7);tick.rotation.y=x*z*.5;g.add(tick);
  }
  g.visible=false;scene.add(g);return g;
}
bombAimMarker=createBombAimMarker();
function calculateArcadeBombPoint(){
  const origin = airSupportPlane?.piloted ? airSupportPlane.group.position : player.position;
  raycaster.setFromCamera(pointer,camera);
  const hit=raycaster.ray.intersectPlane(groundPlane,new THREE.Vector3());
  let point;
  if(hit){point=hit.clone();}
  else{
    const forward = airSupportPlane?.piloted
      ? new THREE.Vector3(Math.sin(airSupportPlane.yaw)*Math.cos(airSupportPlane.pitch),0,Math.cos(airSupportPlane.yaw)*Math.cos(airSupportPlane.pitch)).normalize()
      : new THREE.Vector3();
    if(!airSupportPlane?.piloted){camera.getWorldDirection(forward);forward.y=0;forward.normalize();}
    point=origin.clone().addScaledVector(forward,62);
  }
  point.y=0;
  let offset=point.clone().sub(origin);offset.y=0;
  const distance=offset.length();
  if(distance<18){
    const forward = airSupportPlane?.piloted
      ? new THREE.Vector3(Math.sin(airSupportPlane.yaw),0,Math.cos(airSupportPlane.yaw)).normalize()
      : new THREE.Vector3();
    if(!airSupportPlane?.piloted){camera.getWorldDirection(forward);forward.y=0;forward.normalize();}
    offset=forward.multiplyScalar(18);
  } else if(distance>96) offset.setLength(96);
  point.copy(origin).add(offset);
  point.x=THREE.MathUtils.clamp(point.x,-86,86);
  point.z=THREE.MathUtils.clamp(point.z,-140,218);
  point.y=0;
  return point;
}
function updateBombSight(){
  if(!bombSightActive||!bombAimMarker||!player)return;
  bombSightTarget.copy(calculateArcadeBombPoint());
  bombAimMarker.position.set(bombSightTarget.x,0,bombSightTarget.z);
  const sightOrigin=airSupportPlane?.piloted?airSupportPlane.group.position:player.position;
  const distance=Math.round(sightOrigin.distanceTo(bombSightTarget));
  $('bomb-target-range').textContent=`${distance} М`;
  const pulse=.94+Math.sin(performance.now()*.006)*.06;
  bombAimMarker.scale.setScalar(pulse);
}
function updateAirSupportHud(){
  const button=$('air-support-call');if(!button)return;
  const pilotButton=$('air-support-pilot');
  const active=!!airSupportPlane&&!airSupportPlane.returning;
  const returning=!!airSupportPlane&&airSupportPlane.returning;
  if(active){
    $('air-support-status').textContent=airSupportPlane.piloted?`ТЫ ЗА ШТУРВАЛОМ · ${airSupportPlane.bombsLeft}/3 БОМБ`:`САМОЛЁТ В НЕБЕ · ${airSupportPlane.bombsLeft}/3 БОМБ`;
    button.textContent='САМОЛЁТ В НЕБЕ';button.disabled=true;
    if(pilotButton){pilotButton.disabled=false;pilotButton.textContent=airSupportPlane.piloted?'ВЕРНУТЬСЯ · F':'УПРАВЛЯТЬ · F';}
  } else if(returning){
    $('air-support-status').textContent='САМОЛЁТ ВОЗВРАЩАЕТСЯ';button.textContent='ОЖИДАНИЕ';button.disabled=true;
    if(pilotButton){pilotButton.disabled=true;pilotButton.textContent='НЕДОСТУПНО';}
  } else {
    $('air-support-status').textContent=`ВЫЗОВ · ${AIR_SUPPORT_COST} ОЧКОВ`;button.textContent=`ВЫЗВАТЬ · ${AIR_SUPPORT_COST}`;button.disabled=upgradePoints<AIR_SUPPORT_COST;
    if(pilotButton){pilotButton.disabled=true;pilotButton.textContent='УПРАВЛЯТЬ · F';}
  }
}
function callAirSupport(){
  if(!gameStarted||paused||ended||upgradesOpen)return;
  if(airSupportPlane){showToast(airSupportPlane.returning?'САМОЛЁТ ЕЩЁ ВОЗВРАЩАЕТСЯ':'САМОЛЁТ УЖЕ В НЕБЕ');return;}
  if(upgradePoints<AIR_SUPPORT_COST){showToast(`НУЖНО ЕЩЁ ${AIR_SUPPORT_COST-upgradePoints} ОЧКОВ МОДУЛЕЙ`);return;}
  upgradePoints-=AIR_SUPPORT_COST;
  const group=makeAircraft(0x627f88);group.scale.setScalar(1.25);
  const startX=THREE.MathUtils.clamp(player.position.x-42,-80,80), startZ=THREE.MathUtils.clamp(player.position.z-48,-135,205);
  const initialYaw=Math.atan2(player.position.x-startX,player.position.z-startZ);
  airSupportPlane={group,phase:-Math.PI*.5,bombsLeft:SUPPORT_BOMBS_PER_CALL,returning:false,returnTimer:0,piloted:false,yaw:initialYaw,pitch:0,speed:28,throttle:.55,roll:0};
  group.position.set(startX,36,startZ);group.rotation.set(0,initialYaw,0);
  showToast('САМОЛЁТ ВЫЗВАН · F — ВЗЯТЬ УПРАВЛЕНИЕ');
  updateHud();
}
function togglePilotMode(){
  const a=airSupportPlane;
  if(!a||a.returning){showToast('СНАЧАЛА ВЫЗОВИ САМОЛЁТ · G · 800 ОЧКОВ');return;}
  if(a.piloted){
    a.piloted=false;a.returning=true;a.returnTimer=4.2;
    closeBombSight();
    $('flight-hud').classList.add('hidden');$('flight-reticle').classList.add('hidden');
    if(gameStarted&&!ended&&!(airSupportPlane&&airSupportPlane.piloted))$('crosshair').classList.remove('hidden');
    showToast('УПРАВЛЕНИЕ ПЕРЕДАНО АВТОПИЛОТУ · САМОЛЁТ ВОЗВРАЩАЕТСЯ');
  } else {
    a.piloted=true;a.yaw=a.group.rotation.y||a.yaw||0;a.pitch=0;a.roll=0;a.speed=28;a.throttle=.55;
    a.group.rotation.set(0,a.yaw,0);
    $('flight-hud').classList.remove('hidden');$('flight-reticle').classList.remove('hidden');
    $('crosshair').classList.add('hidden');
    showToast('ТЫ УПРАВЛЯЕШЬ САМОЛЁТОМ · WASD / СТРЕЛКИ');
  }
  updateAirSupportHud();updateFlightHud();
}
function updateFlightHud(){
  const a=airSupportPlane;if(!a||!a.piloted)return;
  $('flight-speed').textContent=`${Math.round(a.speed*18)} КМ/Ч`;
  $('flight-altitude').textContent=`${Math.round(a.group.position.y*10)} М`;
  const heading=((Math.round(a.yaw*180/Math.PI)%360)+360)%360;
  $('flight-heading').textContent=`${String(heading).padStart(3,'0')}°`;
  $('flight-bombs').textContent=`${a.bombsLeft} / 3`;
  $('flight-throttle-fill').style.width=`${Math.round(a.throttle*100)}%`;
}
function updatePilotedAircraft(dt){
  const a=airSupportPlane;if(!a||!a.piloted)return;
  const throttleInput=(keys.KeyW?1:0)-(keys.KeyS?1:0);
  a.throttle=THREE.MathUtils.clamp(a.throttle+throttleInput*dt*.42,.18,1);
  a.speed=17+a.throttle*25;
  const steering=(keys.KeyD?1:0)-(keys.KeyA?1:0);
  a.yaw+=steering*(.38+a.throttle*.28)*dt;
  const pitchInput=(keys.ArrowUp?1:0)-(keys.ArrowDown?1:0);
  a.pitch=THREE.MathUtils.clamp(a.pitch+pitchInput*dt*.48,-.42,.42);
  const forward=new THREE.Vector3(Math.sin(a.yaw)*Math.cos(a.pitch),Math.sin(a.pitch),Math.cos(a.yaw)*Math.cos(a.pitch)).normalize();
  a.group.position.addScaledVector(forward,a.speed*dt*.56);
  a.group.position.x=THREE.MathUtils.clamp(a.group.position.x,-88,88);
  a.group.position.z=THREE.MathUtils.clamp(a.group.position.z,-145,218);
  a.group.position.y=THREE.MathUtils.clamp(a.group.position.y,15,78);
  if(a.group.position.y<=15.02&&a.pitch<0)a.pitch=0;
  if(a.group.position.y>=77.98&&a.pitch>0)a.pitch=0;
  const targetRoll=-steering*.48;
  a.roll+=(targetRoll-a.roll)*(1-Math.exp(-3.8*dt));
  a.group.rotation.set(-a.pitch,a.yaw,a.roll);
  updateFlightHud();
}
function updateFlightCamera(dt){
  const a=airSupportPlane;if(!a||!a.piloted)return;
  const forward=new THREE.Vector3(Math.sin(a.yaw)*Math.cos(a.pitch),Math.sin(a.pitch),Math.cos(a.yaw)*Math.cos(a.pitch)).normalize();
  const desired=a.group.position.clone().addScaledVector(forward,-17).add(new THREE.Vector3(0,5.6,0));
  camera.position.lerp(desired,1-Math.pow(.001,dt));
  const look=a.group.position.clone().addScaledVector(forward,34).add(new THREE.Vector3(0,1.2,0));
  camera.lookAt(look);
  if(bombSightActive)updateBombSight();
}

function toggleBombSight(){
  if(!gameStarted||paused||ended)return;
  if(!airSupportPlane||airSupportPlane.returning||airSupportPlane.bombsLeft<=0){showToast('СНАЧАЛА ВЫЗОВИ САМОЛЁТ · G · 800 ОЧКОВ');return;}
  bombSightActive=!bombSightActive;
  $('bomb-sight-overlay').classList.toggle('hidden',!bombSightActive);
  $('crosshair').classList.toggle('hidden',bombSightActive||!!airSupportPlane?.piloted);
  if(bombAimMarker)bombAimMarker.visible=bombSightActive;
  if(bombSightActive){updateBombSight();showToast('БОМБОВЫЙ ПРИЦЕЛ · ЦЕЛЬ ОТМЕЧЕНА НА МЕСТНОСТИ');}
  else showToast('ОБЫЧНЫЙ ПРИЦЕЛ');
}
function closeBombSight(){
  bombSightActive=false;
  $('bomb-sight-overlay').classList.add('hidden');
  if(gameStarted&&!ended&&!(airSupportPlane&&airSupportPlane.piloted))$('crosshair').classList.remove('hidden');
  if(bombAimMarker)bombAimMarker.visible=false;
}
function dropSupportBomb(){
  if(!bombSightActive||!airSupportPlane||airSupportPlane.returning||airSupportPlane.bombsLeft<=0){showToast('НЕТ ГОТОВОЙ АВИАБОМБЫ');return;}
  updateBombSight();
  const start=airSupportPlane.group.position.clone();
  const target=bombSightTarget.clone();
  const bomb=new THREE.Group();
  const body=new THREE.Mesh(new THREE.CylinderGeometry(.34,.48,1.65,12),mat(0x35413d,.48,.52));body.rotation.x=Math.PI/2;body.castShadow=true;bomb.add(body);
  const nose=new THREE.Mesh(new THREE.ConeGeometry(.35,.62,12),mat(0x59635a,.5,.35));nose.rotation.x=-Math.PI/2;nose.position.z=.98;bomb.add(nose);
  const tail=new THREE.Mesh(new THREE.BoxGeometry(.9,.08,.46),mat(0x49544b,.65,.25));tail.position.z=-.72;bomb.add(tail);
  bomb.position.copy(start);scene.add(bomb);
  supportBombs.push({mesh:bomb,start,target,time:1.65,maxTime:1.65});
  airSupportPlane.bombsLeft--;
  showToast(`БОМБА СБРОШЕНА · ОСТАЛОСЬ ${airSupportPlane.bombsLeft}`);
  updateAirSupportHud();
  if(airSupportPlane.bombsLeft<=0)closeBombSight();
}
function updateAirSupport(dt){
  if(airSupportPlane){
    const a=airSupportPlane;
    if(a.group.userData.propeller)a.group.userData.propeller.rotation.z+=dt*48;
    if(a.returning){a.returnTimer-=dt;a.group.position.y+=dt*2.2;a.group.position.z-=dt*9;if(a.returnTimer<=0){scene.remove(a.group);airSupportPlane=null;$('flight-hud').classList.add('hidden');$('flight-reticle').classList.add('hidden');updateAirSupportHud();}}
    else if(!a.piloted){
      a.phase+=dt*.34;
      const x=player.position.x+Math.cos(a.phase)*76;
      const z=player.position.z+23+Math.sin(a.phase)*38;
      const dx=-Math.sin(a.phase)*76,dz=Math.cos(a.phase)*38;
      a.group.position.set(x,34+Math.sin(a.phase*2)*1.5,z);
      a.group.rotation.y=Math.atan2(dx,dz);
      a.group.rotation.z=-Math.sin(a.phase)*.06;
    }
  }
  for(let i=supportBombs.length-1;i>=0;i--){
    const b=supportBombs[i];b.time-=dt;
    const t=THREE.MathUtils.clamp(1-b.time/b.maxTime,0,1);
    b.mesh.position.set(THREE.MathUtils.lerp(b.start.x,b.target.x,t),THREE.MathUtils.lerp(b.start.y,.65,t)+Math.sin(Math.PI*t)*5,THREE.MathUtils.lerp(b.start.z,b.target.z,t));
    b.mesh.rotation.y+=dt*1.6;
    if(b.time<=0){
      const blastRadius=15;
      addBurst(new THREE.Vector3(b.target.x,.7,b.target.z),0xffa052,5.5);
      for(const enemy of [...enemies]){
        if(!enemy.alive)continue;
        const d=Math.hypot(enemy.group.position.x-b.target.x,enemy.group.position.z-b.target.z);
        if(d<=blastRadius){
          const damage=enemy.isBoss?4:6;
          enemy.hp=Math.max(0,enemy.hp-damage);
          enemy.fill.scale.x=Math.max(.01,enemy.hp/enemy.maxHp);
          enemy.fill.position.x=-(1-enemy.hp/enemy.maxHp)*(enemy.barW-.08)/2;
          if(enemy.hp<=0)removeEnemy(enemy);
          else{score+=45;updateHud();}
        }
      }
      showToast('АВИАУДАР · ИГРОВАЯ ЗОНА ПОРАЖЕНА');
      scene.remove(b.mesh);supportBombs.splice(i,1);
    }
  }
  if(airSupportPlane&&!airSupportPlane.returning&&airSupportPlane.bombsLeft<=0&&supportBombs.length===0){
    airSupportPlane.piloted=false;airSupportPlane.returning=true;airSupportPlane.returnTimer=3.5;closeBombSight();
    $('flight-hud').classList.add('hidden');$('flight-reticle').classList.add('hidden');
    updateAirSupportHud();showToast('БОЕЗАПАС ИСЧЕРПАН · САМОЛЁТ ВОЗВРАЩАЕТСЯ');
  }
}

function updateArtilleryHud(){
  const button=$('artillery-call');if(!button)return;
  button.disabled=upgradePoints<ARTILLERY_COST;
  button.textContent=upgradePoints>=ARTILLERY_COST?'ВЫЗВАТЬ · B':'НЕДОСТАТОЧНО ОЧКОВ';
  $('artillery-status').textContent=upgradePoints>=ARTILLERY_COST?`ГОТОВО · ${ARTILLERY_COST} ОЧКОВ`:`НУЖНО ЕЩЁ ${ARTILLERY_COST-upgradePoints}`;
}
function callArtillery(){
  if(!gameStarted||paused||ended)return;
  if(upgradePoints<ARTILLERY_COST){showToast(`ДЛЯ АРТИЛЛЕРИИ НУЖНО ${ARTILLERY_COST} ОЧКОВ`);return;}
  upgradePoints-=ARTILLERY_COST;updateHud();
  const origin=player.position.clone();
  const direction=new THREE.Vector3();camera.getWorldDirection(direction);
  const target=new THREE.Vector3();
  raycaster.setFromCamera(pointer,camera);
  if(!raycaster.ray.intersectPlane(groundPlane,target)){
    target.copy(origin).addScaledVector(new THREE.Vector3(direction.x,0,direction.z).normalize(),58);
  }
  const delta=target.clone().sub(origin);if(delta.length()>105)target.copy(origin).add(delta.normalize().multiplyScalar(105));
  target.x=THREE.MathUtils.clamp(target.x,-68,68);target.z=THREE.MathUtils.clamp(target.z,-125,190);target.y=.12;
  const marker=new THREE.Group();
  const disk=new THREE.Mesh(new THREE.CircleGeometry(10,40),new THREE.MeshBasicMaterial({color:0xffa15d,transparent:true,opacity:.18,depthWrite:false}));disk.rotation.x=-Math.PI/2;disk.position.y=.03;marker.add(disk);
  const ring=new THREE.Mesh(new THREE.TorusGeometry(10,.13,8,48),new THREE.MeshBasicMaterial({color:0xffb078,transparent:true,opacity:.9}));ring.rotation.x=Math.PI/2;ring.position.y=.08;marker.add(ring);
  marker.position.set(target.x,0,target.z);scene.add(marker);artilleryMarkers.push({group:marker,time:4.6});
  for(let i=0;i<5;i++){
    const impactTarget=target.clone().add(new THREE.Vector3(THREE.MathUtils.randFloatSpread(13),0,THREE.MathUtils.randFloatSpread(13)));
    const mesh=new THREE.Group();
    const shell=new THREE.Mesh(new THREE.CylinderGeometry(.22,.3,.95,10),mat(0x565b52,.55,.5));shell.rotation.x=Math.PI/2;mesh.add(shell);
    const tip=new THREE.Mesh(new THREE.ConeGeometry(.24,.43,10),mat(0x8c8d78,.45,.45));tip.rotation.x=-Math.PI/2;tip.position.z=.62;mesh.add(tip);
    const start=impactTarget.clone().add(new THREE.Vector3(THREE.MathUtils.randFloat(-2,2),52,THREE.MathUtils.randFloat(-2,2)));
    mesh.position.copy(start);scene.add(mesh);
    artilleryShells.push({mesh,start,target:impactTarget,delay:i*.38,time:0,duration:1.15});
  }
  showToast('АРТИЛЛЕРИЯ ВЫЗВАНА · ЗОНА ОТМЕЧЕНА');
}
function updateArtillery(dt){
  for(let i=artilleryMarkers.length-1;i>=0;i--){const m=artilleryMarkers[i];m.time-=dt;m.group.children.forEach(o=>{if(o.material)o.material.opacity=Math.max(0,m.time/4.6)*.85;});if(m.time<=0){scene.remove(m.group);artilleryMarkers.splice(i,1);}}
  for(let i=artilleryShells.length-1;i>=0;i--){
    const s=artilleryShells[i];if(s.delay>0){s.delay-=dt;continue;}s.time+=dt;
    const t=THREE.MathUtils.clamp(s.time/s.duration,0,1);
    s.mesh.position.lerpVectors(s.start,s.target,t);s.mesh.position.y+=Math.sin(Math.PI*t)*7;s.mesh.rotation.x+=dt*2.2;
    if(t>=1){
      addBurst(new THREE.Vector3(s.target.x,.7,s.target.z),0xffa15d,4.3);
      for(const enemy of [...enemies]){if(!enemy.alive)continue;const d=Math.hypot(enemy.group.position.x-s.target.x,enemy.group.position.z-s.target.z);if(d<9.5){const damage=enemy.isBoss?2.4:3.6;enemy.hp=Math.max(0,enemy.hp-damage);enemy.fill.scale.x=Math.max(.01,enemy.hp/enemy.maxHp);enemy.fill.position.x=-(1-enemy.hp/enemy.maxHp)*(enemy.barW-.08)/2;if(enemy.hp<=0)removeEnemy(enemy);}}
      scene.remove(s.mesh);artilleryShells.splice(i,1);
    }
  }
}

const missions = [
  {name:'ПЕРИМЕТР',location:'КРАСНЫЙ КАНЬОН', objective:'ЗАЧИСТИТЬ ПЕРВЫЙ КОНТУР', count:3, hp:2, story:'Связь с передовым постом пропала. Твой экипаж — первая группа, которая добралась до сектора.', quote:'ШТАБ: «Проверь периметр. Неизвестные машины замечены у старой дороги».', color:0x8a765b},
  {name:'СЛЕД В ПЕСКЕ',location:'СУХОЕ РУСЛО', objective:'ПЕРЕХВАТИТЬ РАЗВЕДЧИКОВ', count:4, hp:2, story:'Разведчики противника отступили к высохшему руслу. Их радиомаяк указывает на заброшенную базу.', quote:'РАЗВЕДКА: «Они явно прикрывают что-то крупнее».', color:0x9a805f},
  {name:'ЗАБРОШЕННЫЙ ПОСТ',location:'ЗАБРОШЕННЫЙ ГОРОД', objective:'ВЕРНУТЬ КОНТРОЛЬ НАД ПОСТОМ', count:4, hp:3, story:'На посту остались работающие передатчики. Удержи площадку, пока техника противника не заглушила сигнал.', quote:'ШТАБ: «Нам нужны данные с вышки. Действуй быстро».', color:0x7b735e},
  {name:'ГОРЯЧИЙ МАРШРУТ',location:'ПОРТ СНАБЖЕНИЯ', objective:'ОТКРЫТЬ ПУТЬ К МОСТУ', count:5, hp:3, story:'Колонна снабжения застряла на южной дороге. Вражеские машины перекрывают проход.', quote:'КОЛОННА: «Маршрут закрыт. Ждём, пока вы расчистите дорогу».', color:0x927050},
  {name:'РАЗРУШЕННЫЙ МОСТ', objective:'УСТРАНИТЬ ЗАСАДУ', count:5, hp:4, story:'У моста обнаружена засада. Противник укрепился среди бетонных остатков и не собирается отступать.', quote:'ШТАБ: «Это уже не патруль. Будь осторожен».', color:0x756d5b},
  {name:'ТИХАЯ ДОЛИНА',location:'ХВОЙНАЯ ДОЛИНА', objective:'УНИЧТОЖИТЬ МОБИЛЬНУЮ ГРУППУ', count:6, hp:4, story:'В долине слишком тихо. Сканеры показывают несколько движущихся целей, которые сходятся к твоей позиции.', quote:'ОПЕРАТОР: «Несколько отметок идут прямо на тебя!»', color:0x6d775d},
  {name:'РАДИОВЫШКА', objective:'ПРОРВАТЬСЯ К ПЕРЕДАТЧИКУ', count:6, hp:5, story:'Передатчик снова подал сигнал. Противник выслал охрану, чтобы не дать отправить координаты штабу.', quote:'ШТАБ: «Осталось немного. Нам нужен этот сигнал».', color:0x786b5c},
  {name:'СТАЛЬНОЙ КОРИДОР', objective:'ПРОБИТЬ ОБОРОНУ', count:7, hp:5, story:'Данные указывают на укреплённый коридор. За ним находится командный узел неизвестной тяжёлой машины.', quote:'РАЗВЕДКА: «За укреплениями фиксируется очень крупная цель».', color:0x776454},
  {name:'ПОСЛЕДНИЙ РУБЕЖ', objective:'УДЕРЖАТЬ ПОЗИЦИЮ И ЗАЧИСТИТЬ СЕКТОР', count:8, hp:6, story:'Командный узел активен. Его охрана пытается выиграть время для прибытия главной машины.', quote:'КОМАНДИР: «Это последний заслон. После него будет сам Титан».', color:0x87634f},
  {name:'КРЕПОСТЬ «ТИТАН»',location:'КРЕПОСТЬ «ТИТАНА»', objective:'УНИЧТОЖИТЬ КОМАНДНЫЙ ТАНК «ТИТАН»', boss:true, hp:26, story:'Из пыли выходит «Титан» — экспериментальная тяжёлая машина, которая координировала все отряды. Это финальная цель операции.', quote:'ШТАБ: «Вся операция зависит от тебя. Выведи Титана из строя!»', color:0x70534a}
];

function createEnemy(x, z, index, options = {}) {
  const isBoss = !!options.boss;
  const enemyVariant=options.variant||(isBoss?'heavy':['scout','assault','heavy'][index%3]);
  const tank = makeTank({ color: options.color || [0x80624f, 0x77725e, 0x6f6258][index % 3], enemy: true, boss: isBoss, variant:enemyVariant });
  if(isBoss) tank.scale.multiplyScalar(1.45);
  tank.position.set(x, 0, z); tank.rotation.y = Math.atan2(-x, -z); scene.add(tank);
  const healthBar = new THREE.Group();
  const barW = isBoss ? 3.9 : 2.3;
  const back = new THREE.Mesh(new THREE.PlaneGeometry(barW, isBoss?.22:.16), new THREE.MeshBasicMaterial({ color: 0x202722, side: THREE.DoubleSide }));
  const fill = new THREE.Mesh(new THREE.PlaneGeometry(barW-.08, isBoss?.14:.09), new THREE.MeshBasicMaterial({ color: isBoss?0xff744e:0xffb078, side: THREE.DoubleSide }));
  fill.position.z = .01; healthBar.add(back, fill); healthBar.position.y = isBoss ? 7.4 : 4.5; tank.add(healthBar);
  const maxHp = options.hp || 3;
  const enemy = { group: tank, hp: maxHp, maxHp, barW, fire: isBoss ? 1.0 : THREE.MathUtils.randFloat(1.1, 2.8), move: Math.random(), healthBar, fill, alive: true, index, isBoss, name: options.name || (isBoss?'ТИТАН':'БРОНЕЦЕЛЬ') };
  enemies.push(enemy); if(isBoss) bossEnemy=enemy;
}

function clearCombatObjects(){
  spawnQueue.length=0; spawnQueueTimer=0;
  for(const enemy of enemies) scene.remove(enemy.group); enemies.length=0; bossEnemy=null;
  for(const p of projectiles) scene.remove(p.mesh); projectiles.length=0;
}
function showMissionBrief(data,index){
  $('mission-intro-title').textContent=`МИССИЯ ${index+1}/10 · ${data.name}`;
  $('mission-intro-text').textContent=data.story;
  $('mission-intro-quote').textContent=`ЛОКАЦИЯ: ${data.location||'ПОЛЕ БОЯ'} · ${data.quote}`;
  $('mission-intro').classList.remove('hidden');
  clearTimeout(briefingTimer);briefingTimer=setTimeout(()=>$('mission-intro').classList.add('hidden'),6500);
}
function beginMission(index){
  if(index>=missions.length){endGame(true);return;}
  clearCombatObjects();currentMission=index;missionTransition=false;
  if(bombSightActive)closeBombSight();
  const data=missions[index];
  if(index>0) health=Math.min(getMaxHealth(),health+12);
  // Every round begins at the start of a fresh route. The player drives forward toward the exits.
  player.position.set(0,0,-58);player.rotation.set(0,0,0);playerSpeed=0;
  turretYaw=0;turretTargetYaw=0;cameraYaw=0;cameraPitch=.32;
  buildMissionLocation(data,index);
  $('mission-index').textContent=`${index+1} / 10`;
  $('mission-title').textContent=data.name;
  $('mission-objective').textContent=`${data.objective} · ${data.location||'НОВАЯ ЛОКАЦИЯ'}`;
  $('boss-hud').classList.toggle('hidden',!data.boss);
  if(data.boss){$('boss-name').textContent='ТИТАН · ТЯЖЁЛЫЙ КОМАНДНЫЙ ТАНК';$('boss-health-fill').style.width='100%';}
  const count=data.boss?3:data.count;
  for(let i=0;i<count;i++){
    const lane=spawnLanes[i%spawnLanes.length];
    let opts={hp:data.boss?(i===0?data.hp:5):data.hp,color:i===0?data.color:undefined,variant:data.boss?(i===0?'heavy':'assault'):['scout','assault','heavy'][i%3]};
    if(data.boss&&i===0){opts.boss=true;opts.name='ТИТАН';}
    else if(data.boss)opts.hp=5;
    const x=lane+THREE.MathUtils.randFloat(-1.1,1.1);
    const z=146+Math.floor(i/spawnLanes.length)*3.3;
    spawnQueue.push({x,z,index:i,options:opts});
  }
  spawnQueueTimer=.55;
  updateHud();showMissionBrief(data,index);
}
function updateSpawnQueue(dt){
  if(!spawnQueue.length)return;
  spawnQueueTimer-=dt;
  if(spawnQueueTimer<=0){
    const next=spawnQueue.shift();createEnemy(next.x,next.z,next.index,next.options);
    spawnQueueTimer=1.35;
    if(spawnQueue.length)showToast('ВРАЖЕСКАЯ ТЕХНИКА ВЫЕЗЖАЕТ ИЗ ТОННЕЛЯ');
  }
}

function moduleEffectText(id, level){
  switch(id){
    case 'armor': return `Снижение урона: ${level*10}%`;
    case 'engine': return `Скорость: +${level*12}%`;
    case 'loader': return `Перезарядка: ${getReloadDurationForLevel(level).toFixed(2)} сек.`;
    case 'cannon': return `Урон снаряда: ${1+level} ед.`;
    case 'ammo': return `Магазин: ${baseMaxAmmo+level*2} снарядов`;
    case 'repair': return `Прочность: ${100+level*25} ед.`;
    case 'stabilizer': return `Скорость башни: ${(0.58+level*.09).toFixed(2)} рад/с`;
    default: return '';
  }
}
function getReloadDurationForLevel(level){return Math.max(2.45,baseReloadDuration-level*.45);}
function renderUpgradeShop(){
  $('module-points-balance').textContent=upgradePoints.toLocaleString('ru-RU');
  const moduleKicker=$('upgrade-screen')?.querySelector('.upgrade-kicker');if(moduleKicker)moduleKicker.textContent=`ТЕХНИЧЕСКИЙ ОТСЕК · ${selectedTank.name}`;
  $('modules-level-count').textContent=`${totalModuleLevels()} / 21`;
  $('module-grid').innerHTML=moduleDefs.map(def=>{
    const level=moduleLevels[def.id],maxed=level>=def.max,cost=moduleCost(def,level),canAfford=upgradePoints>=cost;
    const nextText=maxed?'МАКСИМАЛЬНЫЙ УРОВЕНЬ':moduleEffectText(def.id,level+1);
    const button=maxed?'<button class="module-buy is-maxed" disabled>МОДУЛЬ УЛУЧШЕН МАКСИМАЛЬНО</button>':`<button class="module-buy" data-buy-module="${def.id}" ${canAfford?'':'disabled'}><span>УЛУЧШИТЬ · ${level+1}/${def.max}</span><b>${cost.toLocaleString('ru-RU')} ОЧКОВ</b></button>`;
    return `<article class="module-card ${maxed?'maxed':''}"><div class="module-card-top"><span class="module-icon">${def.icon}</span><div><h3>${def.name}</h3><small class="module-level">УРОВЕНЬ ${level} / ${def.max}</small></div></div><p>${def.desc}</p><div class="module-effect"><span>${maxed?'ТЕКУЩИЙ ЭФФЕКТ':'СЛЕДУЮЩИЙ УРОВЕНЬ'}</span><strong>${maxed?moduleEffectText(def.id,level):nextText}</strong></div>${button}</article>`;
  }).join('');
  $('module-grid').querySelectorAll('[data-buy-module]').forEach(button=>button.addEventListener('click',()=>buyModule(button.dataset.buyModule)));
}
function buyModule(id){
  const def=moduleDefs.find(item=>item.id===id);if(!def)return;
  const level=moduleLevels[id];if(level>=def.max)return;
  const cost=moduleCost(def,level);
  if(upgradePoints<cost){showToast(`НЕДОСТАТОЧНО ОЧКОВ · НУЖНО ${cost}`);return;}
  upgradePoints-=cost;moduleLevels[id]++;
  if(id==='repair')health=Math.min(getMaxHealth(),health+25);
  if(id==='ammo')ammoInMag=Math.min(getMaxAmmo(),ammoInMag+2);
  if(id==='loader'&&reloadTimer>0)reloadTimer=Math.min(reloadTimer,getReloadDuration());
  applyModuleVisuals();updateHud();renderUpgradeShop();
  showToast(`${def.name} · УРОВЕНЬ ${moduleLevels[id]} УСТАНОВЛЕН`);
}
function openUpgradeShop(){
  if(!gameStarted||ended||upgradesOpen)return;
  upgradesWasPaused=paused;paused=true;upgradesOpen=true;
  $('pause-screen').classList.add('hidden');$('upgrade-screen').classList.remove('hidden');
  if(document.pointerLockElement)document.exitPointerLock();
  renderUpgradeShop();
}
function closeUpgradeShop(){
  if(!upgradesOpen)return;
  upgradesOpen=false;$('upgrade-screen').classList.add('hidden');paused=upgradesWasPaused;
  $('pause-screen').classList.toggle('hidden',!paused);
  if(!paused&&renderer.domElement.requestPointerLock)renderer.domElement.requestPointerLock();
}
$('modules-button').addEventListener('click',openUpgradeShop);
$('air-support-call').addEventListener('click',callAirSupport);
$('air-support-pilot').addEventListener('click',togglePilotMode);
$('artillery-call').addEventListener('click',callArtillery);
$('pause-modules-button').addEventListener('click',openUpgradeShop);
$('close-upgrades').addEventListener('click',closeUpgradeShop);

function updateHud() {
  $('kills').textContent = kills;
  $('score').textContent = score.toLocaleString('ru-RU');
  $('health-value').textContent = `${Math.max(0, Math.ceil(health))} / ${getMaxHealth()}`;
  $('health-fill').style.width = `${Math.max(0, health / getMaxHealth() * 100)}%`;
  $('health-fill').style.background = health < getMaxHealth() * .3 ? '#ff805e' : 'var(--accent)';
  $('ammo-count').textContent = `${ammoInMag} / ${getMaxAmmo()}`;
  $('reload-status').textContent = reloadTimer>0 ? `ПЕРЕЗАРЯДКА ${reloadTimer.toFixed(1)} С` : (ammoInMag===getMaxAmmo()?'ГОТОВ К БОЮ · R — ПЕРЕЗАРЯДКА':'ОСТАЛОСЬ СНАРЯДОВ · R — ПЕРЕЗАРЯДКА');
  $('reload-fill').style.width = `${reloadTimer>0?(1-reloadTimer/getReloadDuration())*100:(ammoInMag/getMaxAmmo())*100}%`;
  $('upgrade-points').textContent = upgradePoints.toLocaleString('ru-RU');
  if($('speed-value'))$('speed-value').textContent=airSupportPlane?.piloted?`САМОЛЁТ · ${Math.round(airSupportPlane.speed*18)} КМ/Ч`:`${selectedTank.className} · ${Math.round(Math.abs(playerSpeed)*4.5)} КМ/Ч`;
  if(airSupportPlane?.piloted){$('ammo-count').textContent=`${airSupportPlane.bombsLeft} / 3`; $('reload-status').textContent='БОМБЫ · V — ПРИЦЕЛ · SPACE — СБРОС'; $('reload-fill').style.width=`${airSupportPlane.bombsLeft/3*100}%`; }
  $('modules-level-count').textContent = `${totalModuleLevels()} / 21`;
  updateAirSupportHud();updateArtilleryHud();
  if(bossEnemy && bossEnemy.alive){$('boss-health-fill').style.width=`${Math.max(0,bossEnemy.hp/bossEnemy.maxHp*100)}%`;$('boss-hud').classList.remove('hidden');}
  else $('boss-hud').classList.add('hidden');
}
function showToast(message) {
  $('toast').textContent = message; $('toast').classList.remove('hidden');
  clearTimeout(lastToast); lastToast = setTimeout(() => $('toast').classList.add('hidden'), 1700);
}
function startGame() {
  $('pause-screen').classList.add('hidden'); $('end-screen').classList.add('hidden');
  $('topbar').classList.remove('hidden'); $('bottom-hud').classList.remove('hidden'); $('crosshair').classList.toggle('hidden',!!airSupportPlane?.piloted); $('footer-hint').classList.remove('hidden'); $('modules-button').classList.remove('hidden'); $('air-support-panel').classList.remove('hidden'); $('artillery-support-panel').classList.remove('hidden');
  gameStarted = true; paused = false; ended = false;updateAirSupportHud();
}
function pauseGame() {
  if (!gameStarted || ended || upgradesOpen) return;
  paused = !paused;
  $('pause-screen').classList.toggle('hidden', !paused);
  if (paused && document.pointerLockElement) document.exitPointerLock();
  if (!paused && renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock();
}
function endGame(victory = false) {
  ended = true; paused = true; gameStarted = false;
  if (document.pointerLockElement) document.exitPointerLock();
  $('boss-hud').classList.add('hidden'); $('mission-intro').classList.add('hidden'); $('upgrade-screen').classList.add('hidden'); $('modules-button').classList.add('hidden'); $('air-support-panel').classList.add('hidden'); $('artillery-support-panel').classList.add('hidden'); $('flight-hud').classList.add('hidden'); $('flight-reticle').classList.add('hidden'); upgradesOpen=false;closeBombSight();
  $('end-title').textContent = victory ? 'ОПЕРАЦИЯ ВЫПОЛНЕНА' : 'ТАНК ПОВРЕЖДЁН';
  $('end-summary').textContent = victory ? `«Титан» выведен из строя. Все 10 миссий пройдены. Уничтожено целей: ${kills}. Итоговый счёт: ${score}.` : `Кампания остановлена на миссии ${Math.max(1,currentMission+1)}/10. Уничтожено целей: ${kills}. Счёт: ${score}.`;
  $('end-screen').classList.remove('hidden');
}
$('resume-button').addEventListener('click', () => { paused = false; $('pause-screen').classList.add('hidden'); if (renderer.domElement.requestPointerLock) renderer.domElement.requestPointerLock(); });
$('restart-button').addEventListener('click', () => location.reload());
let chosenTankId='assault';
document.querySelectorAll('.tank-option').forEach(option=>option.addEventListener('click',()=>{
  chosenTankId=option.dataset.tank;
  document.querySelectorAll('.tank-option').forEach(item=>item.classList.toggle('selected',item===option));
}));
$('start-campaign').addEventListener('click',()=>{
  configurePlayerTank(chosenTankId);
  $('tank-select-screen').classList.add('hidden');
  startGame();beginMission(0);updateHud();
  showToast(`ЭКИПАЖ ГОТОВ · ${selectedTank.name}`);
});

renderer.domElement.addEventListener('click', () => {
  // Browsers require a user gesture before locking the pointer. The battle itself
  // starts automatically; the first click only captures the mouse.
  if (gameStarted && !paused && !ended && !pointerLocked) {
    renderer.domElement.requestPointerLock?.();
    showToast('МЫШЬ АКТИВИРОВАНА · ESC — ПАУЗА');
  }
});
document.addEventListener('pointerlockchange', () => {
  pointerLocked = document.pointerLockElement === renderer.domElement;
});
document.addEventListener('mousemove', (event) => {
  if (!pointerLocked || paused || !gameStarted || airSupportPlane?.piloted) return;
  turretTargetYaw = THREE.MathUtils.clamp(turretTargetYaw - event.movementX * .00225,-2.55,2.55);
  cameraPitch = THREE.MathUtils.clamp(cameraPitch + event.movementY * .0018, .08, .72);
});
document.addEventListener('keydown', (event) => {
  keys[event.code] = true;
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.code)) event.preventDefault();
  if (event.code === 'KeyU' && !event.repeat && gameStarted && !ended) { event.preventDefault(); upgradesOpen ? closeUpgradeShop() : openUpgradeShop(); return; }
  if (event.code === 'Escape' && upgradesOpen) { event.preventDefault(); closeUpgradeShop(); return; }
  if (event.code === 'Escape' && gameStarted && !ended) { if(bombSightActive)closeBombSight(); pauseGame(); }
  if (event.code === 'KeyG' && !event.repeat && gameStarted && !paused && !ended) { event.preventDefault(); callAirSupport(); return; }
  if (event.code === 'KeyB' && !event.repeat && gameStarted && !paused && !ended) { event.preventDefault(); callArtillery(); return; }
  if (event.code === 'KeyV' && !event.repeat && gameStarted && !paused && !ended) { event.preventDefault(); toggleBombSight(); return; }
  if (event.code === 'KeyF' && !event.repeat && gameStarted && !paused && !ended) { event.preventDefault(); togglePilotMode(); return; }
  if (event.code === 'Space' && !event.repeat && gameStarted && !paused && !ended) { if(bombSightActive)dropSupportBomb(); else if(airSupportPlane?.piloted)showToast('НАЖМИ V, ЧТОБЫ ОТКРЫТЬ БОМБОВЫЙ ПРИЦЕЛ'); else firePlayer(); }
  if (event.code === 'KeyR' && !event.repeat && gameStarted && !paused && !ended) startReload();
});
document.addEventListener('keyup', (event) => { keys[event.code] = false; });
document.addEventListener('mousedown', (event) => { if (event.button === 0 && pointerLocked && gameStarted && !paused && !ended && !bombSightActive && !airSupportPlane?.piloted) firePlayer(); });

function getMuzzleWorld(group, gunPivot) {
  const p = new THREE.Vector3(0, 0, 2.7);
  gunPivot.localToWorld(p);
  group.worldToLocal(p); group.localToWorld(p);
  return p;
}
function startReload(){
  if(airSupportPlane?.piloted)return;
  if(reloadTimer>0||ammoInMag===getMaxAmmo()||!gameStarted||paused||ended)return;
  reloadTimer=getReloadDuration();showToast('ПЕРЕЗАРЯДКА · НЕ СПЕШИ');updateHud();
}
function firePlayer() {
  if (airSupportPlane?.piloted) return;
  if (!gameStarted || paused || ended || fireCooldown > 0) return;
  if(reloadTimer>0){showToast('ИДЁТ ПЕРЕЗАРЯДКА');return;}
  if(ammoInMag<=0){startReload();return;}
  fireCooldown = .48;ammoInMag--;updateHud();
  const origin = new THREE.Vector3();
  barrel.getWorldPosition(origin);
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  // Fictional arcade shell travels along the sightline, not a real-world ballistics model.
  const bolt = new THREE.Mesh(new THREE.SphereGeometry(.22, 10, 8), new THREE.MeshBasicMaterial({ color: 0xd9f36a }));
  bolt.position.copy(origin).addScaledVector(dir, 2.3); scene.add(bolt);
  const glow = new THREE.PointLight(0xd9f36a, 2.5, 6); bolt.add(glow);
  projectiles.push({ mesh: bolt, velocity: dir.multiplyScalar(68), life: 2.4, owner: 'player' });
  if(ammoInMag===0)startReload();
}
function enemyFire(enemy) {
  const origin = new THREE.Vector3();
  enemy.group.userData.gunPivot.getWorldPosition(origin);
  const target = player.position.clone().add(new THREE.Vector3(0, 1.1, 0));
  const dir = target.sub(origin).normalize();
  const boss=!!enemy.isBoss;
  const bolt = new THREE.Mesh(new THREE.SphereGeometry(boss?.42:.24, 14, 10), new THREE.MeshBasicMaterial({ color: boss?0xff5c36:0xff9b54 }));
  bolt.position.copy(origin).addScaledVector(dir, boss?3.4:2.5); scene.add(bolt);
  const glow = new THREE.PointLight(boss?0xff4d28:0xff7138, boss?3.2:1.8, boss?9:5); bolt.add(glow);
  projectiles.push({ mesh: bolt, velocity: dir.multiplyScalar(boss?44:37), life: 3.1, owner: 'enemy', damage:boss?15:9 });
}
function addBurst(position, color = 0xffb66f, size = 1) {
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(.7 * size, 12, 8), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .75, wireframe: true }));
  mesh.position.copy(position); scene.add(mesh);
  effects.push({ mesh, life: .32, max: .32 });
}
function damagePlayer(amount) {
  const reducedAmount=amount*(1-getDamageReduction());
  health = Math.max(0, health - reducedAmount); hitFlash = .18; updateHud();
  if (health <= 0) endGame();
}
function removeEnemy(enemy) {
  enemy.alive = false; scene.remove(enemy.group);
  addBurst(enemy.group.position.clone().add(new THREE.Vector3(0, 1.5, 0)), 0xffa45a, enemy.isBoss?4:2.2);
  kills++; score += enemy.isBoss ? 3000 : 250;
  const moduleReward=enemy.isBoss?1000:120;upgradePoints+=moduleReward;
  updateHud();showToast(`${enemy.isBoss?'+3000':'+250'} · УНИЧТОЖЕНО · +${moduleReward} ОЧКОВ МОДУЛЕЙ`);
  if(enemy.isBoss) bossEnemy=null;
  const alive = enemies.filter(e => e.alive).length;
  if (alive === 0 && spawnQueue.length===0 && !missionTransition) {
    missionTransition=true;
    const missionReward=currentMission===9?500:180;upgradePoints+=missionReward;updateHud();
    showToast(`СЕКТОР ЗАЧИЩЕН · +${missionReward} ОЧКОВ МОДУЛЕЙ`);
    setTimeout(()=>{if(!ended)beginMission(currentMission+1);},currentMission===9?2600:2300);
  }
}

function updatePlayer(dt) {
  const throttle=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0);
  const steering=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0);
  const maxSpeed=getPlayerSpeed();
  const targetSpeed=throttle>0?maxSpeed:throttle<0?-maxSpeed*.42:0;
  const changingDirection=Math.sign(targetSpeed)!==Math.sign(playerSpeed)&&Math.abs(playerSpeed)>.3;
  const rate=throttle===0?3.4:(changingDirection?13.5:6.8);
  playerSpeed+=THREE.MathUtils.clamp(targetSpeed-playerSpeed,-rate*dt,rate*dt);
  if(Math.abs(playerSpeed)<.035&&throttle===0)playerSpeed=0;
  const speedRatio=THREE.MathUtils.clamp(Math.abs(playerSpeed)/maxSpeed,0,1);
  // Differential track steering: slow pivot at standstill, stronger steering once moving.
  const reverseSign=playerSpeed<-.15?-1:1;
  const turnRate=.32+speedRatio*.72;
  player.rotation.y+=steering*turnRate*reverseSign*dt;
  const oldX=player.position.x,oldZ=player.position.z;
  player.position.x+=Math.sin(player.rotation.y)*playerSpeed*dt;
  player.position.z+=Math.cos(player.rotation.y)*playerSpeed*dt;
  player.position.x=THREE.MathUtils.clamp(player.position.x,-68,68);
  player.position.z=THREE.MathUtils.clamp(player.position.z,-130,210);
  let collided=false;
  for(const ob of obstacles){
    const dx=player.position.x-ob.x,dz=player.position.z-ob.z,d=Math.hypot(dx,dz),min=ob.r+2.45;
    if(d<min&&d>.001){player.position.x=ob.x+dx/d*min;player.position.z=ob.z+dz/d*min;collided=true;}
  }
  // Tanks have mass: scenery and enemy hulls push back instead of allowing ghosting through.
  for(const enemy of enemies){if(!enemy.alive)continue;const dx=player.position.x-enemy.group.position.x,dz=player.position.z-enemy.group.position.z,d=Math.hypot(dx,dz),min=4.5;if(d<min&&d>.001){player.position.x=enemy.group.position.x+dx/d*min;player.position.z=enemy.group.position.z+dz/d*min;collided=true;}}
  if(collided){playerSpeed*=.28;addBurst(new THREE.Vector3(player.position.x,.45,player.position.z),0xb6a88a,.45);}
  const leanTarget=-steering*speedRatio*.035;
  player.rotation.z+=(leanTarget-player.rotation.z)*(1-Math.exp(-4*dt));
  const suspensionTarget=Math.sin(performance.now()*.008)*.018*speedRatio;player.position.y+=(suspensionTarget-player.position.y)*(1-Math.exp(-5*dt));
  if(keys.KeyQ)turretTargetYaw+=dt*1.05;
  if(keys.KeyE)turretTargetYaw-=dt*1.05;
  // The turret has a realistic-feeling traverse limit; rotate the hull to follow targets outside it.
  turretTargetYaw=THREE.MathUtils.clamp(turretTargetYaw,-2.55,2.55);
  const yawDelta=Math.atan2(Math.sin(turretTargetYaw-turretYaw),Math.cos(turretTargetYaw-turretYaw));
  const maxTraverse=getTurretTraverse();
  turretYaw+=THREE.MathUtils.clamp(yawDelta,-maxTraverse*dt,maxTraverse*dt);
  cameraYaw=turretYaw;turret.rotation.y=turretYaw;
  const speedNode=$('speed-value');if(speedNode)speedNode.textContent=`${selectedTank.className} · ${Math.round(Math.abs(playerSpeed)*4.5)} КМ/Ч`;
}
function updateEnemies(dt) {
  for (const enemy of enemies) {
    if (!enemy.alive) continue;
    const group = enemy.group;
    const toPlayer = player.position.clone().sub(group.position); const distance = toPlayer.length();
    const desired = Math.atan2(toPlayer.x, toPlayer.z);
    let angleDiff = Math.atan2(Math.sin(desired - group.rotation.y), Math.cos(desired - group.rotation.y));
    group.rotation.y += THREE.MathUtils.clamp(angleDiff, -dt * .8, dt * .8);
    group.userData.turretGroup.rotation.y = -group.rotation.y + desired;
    if (distance > 19) {
      const speed = enemy.isBoss ? (distance>40?3.4:1.35) : (distance > 40 ? 5.2 : 2.8);
      group.position.x += Math.sin(group.rotation.y) * speed * dt;
      group.position.z += Math.cos(group.rotation.y) * speed * dt;
    }
    enemy.fire -= dt;
    if (distance < 82 && enemy.fire <= 0) { enemyFire(enemy); enemy.fire = enemy.isBoss ? THREE.MathUtils.randFloat(1.25,1.75) : THREE.MathUtils.randFloat(2.2, 3.4); }
    enemy.healthBar.lookAt(camera.position);
  }
}
function updateProjectiles(dt) {
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i]; p.life -= dt; p.mesh.position.addScaledVector(p.velocity, dt);
    let remove = p.life <= 0;
    if (p.owner === 'player') {
      for (const enemy of enemies) {
        if (!enemy.alive) continue;
        const target = enemy.group.position.clone().add(new THREE.Vector3(0, 1.2, 0));
        if (p.mesh.position.distanceTo(target) < 2.5) {
          enemy.hp=Math.max(0,enemy.hp-getShellDamage()); enemy.fill.scale.x = Math.max(.01, enemy.hp / enemy.maxHp); enemy.fill.position.x = -(1 - enemy.hp / enemy.maxHp) * (enemy.barW - .08) / 2;
          addBurst(p.mesh.position, 0xd9f36a, .8); remove = true;
          if (enemy.hp <= 0) removeEnemy(enemy); else { score += 30; updateHud(); }
          break;
        }
      }
    } else if (p.mesh.position.distanceTo(player.position.clone().add(new THREE.Vector3(0, 1, 0))) < 2.8) {
      damagePlayer(p.damage || 9); addBurst(p.mesh.position, 0xff815b, 1); remove = true;
    }
    // Remove bolts that hit arena scenery.
    if (!remove) for (const ob of obstacles) if (Math.hypot(p.mesh.position.x - ob.x, p.mesh.position.z - ob.z) < ob.r) { remove = true; break; }
    if (remove) { scene.remove(p.mesh); projectiles.splice(i, 1); }
  }
}
function updateEffects(dt) {
  for (let i = effects.length - 1; i >= 0; i--) {
    const e = effects[i]; e.life -= dt;
    const progress = 1 - e.life / e.max;
    e.mesh.scale.setScalar(1 + progress * 2.5);
    e.mesh.material.opacity = Math.max(0, 1 - progress);
    if (e.life <= 0) { scene.remove(e.mesh); effects.splice(i, 1); }
  }
}
function updateCamera(dt) {
  const yaw = player.rotation.y + cameraYaw;
  const distance = 15.2;
  const back = new THREE.Vector3(Math.sin(yaw),0,Math.cos(yaw));
  const desired = new THREE.Vector3(
    player.position.x - back.x * distance,
    player.position.y + 5.2 + cameraPitch*2.35,
    player.position.z - back.z * distance
  );
  camera.position.lerp(desired, 1 - Math.pow(.001, dt));
  const aimY=THREE.MathUtils.clamp(2.5-(cameraPitch-.32)*12,.55,6.2);
  const aimPoint=player.position.clone().add(new THREE.Vector3(Math.sin(yaw)*75,aimY,Math.cos(yaw)*75));
  camera.lookAt(aimPoint);
  const sightDirection=new THREE.Vector3();camera.getWorldDirection(sightDirection);
  barrel.rotation.x=-Math.asin(THREE.MathUtils.clamp(sightDirection.y,-.8,.8));
  updateReticle();
  if(bombSightActive)updateBombSight();
}
function updateReticle(){
  if(!gameStarted||paused||ended)return;
  raycaster.setFromCamera(pointer,camera);
  const targets=enemies.filter(e=>e.alive).map(e=>e.group);
  const hits=raycaster.intersectObjects(targets,true);
  screenTarget=null;
  if(hits.length){
    let obj=hits[0].object;while(obj.parent&&!obj.userData.enemy)obj=obj.parent;
    screenTarget=enemies.find(e=>e.alive&&e.group===obj)||null;
  }
  const cross=$('crosshair');cross.classList.toggle('locked',!!screenTarget);
  $('reticle-target').textContent=screenTarget?(screenTarget.isBoss?'БОСС · ТИТАН':'ЦЕЛЬ ЗАХВАЧЕНА'):'ПРИЦЕЛ';
  $('reticle-range').textContent=screenTarget?`${Math.round(player.position.distanceTo(screenTarget.group.position))} М`:'ЦЕНТР · ГОТОВ';
}
camera.position.set(0, 8, -14); camera.lookAt(0, 1, 0);

// The player chooses one of three fictional tanks before the campaign begins.
$('vehicle-name').textContent=selectedTank.name;
updateHud();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), .04);
  if (gameStarted && !paused && !ended) {
    fireCooldown = Math.max(0, fireCooldown - dt);
    if(reloadTimer>0){reloadTimer=Math.max(0,reloadTimer-dt);if(reloadTimer===0){ammoInMag=getMaxAmmo();showToast('ПЕРЕЗАРЯДКА ЗАВЕРШЕНА');}updateHud();}
    if(airSupportPlane?.piloted)updatePilotedAircraft(dt);else updatePlayer(dt);
    updateSpawnQueue(dt); updateEnemies(dt); updateProjectiles(dt); updateEffects(dt); updateDust(dt); updateAircraft(dt); updateAirRaids(dt); updateAirSupport(dt); updateArtillery(dt);
    animateTankTracks(player);
    for(const enemy of enemies)if(enemy.alive)animateTankTracks(enemy.group);
    if(airSupportPlane?.piloted)updateFlightCamera(dt);else updateCamera(dt);
  } else {
    updateEffects(dt); updateDust(dt);
    if (!gameStarted) { camera.position.x = Math.sin(performance.now() * .00008) * 2; camera.lookAt(0, 1, 0); updateAircraft(dt); updateAirSupport(dt); updateArtillery(dt); }
  }
  if (hitFlash > 0) {
    hitFlash -= dt;
    renderer.domElement.style.filter = hitFlash > 0 ? 'saturate(1.3) brightness(1.12)' : '';
  }
  renderer.render(scene, camera);
}
animate();

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
});

updateHud();
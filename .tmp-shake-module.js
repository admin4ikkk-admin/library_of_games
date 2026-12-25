
import * as THREE from 'three';
import { GLTFLoader } from './vendor/GLTFLoader.js';

const host=document.getElementById('threeStage');
let scene,camera,renderer,piggy;
const falling=[];
let lastAmount=0;
let initialized=false;

function resizeRenderer(){
  if(!renderer||!camera||!host) return;
  const width=Math.max(300,host.clientWidth||620);
  const height=Math.max(300,host.clientHeight||690);
  camera.aspect=width/height;
  camera.updateProjectionMatrix();
  renderer.setSize(width,height,false);
}

function init(){
  if(initialized) { resizeRenderer(); return; }
  initialized=true;
  scene=new THREE.Scene();
  const width=Math.max(300,host.clientWidth||620);
  const height=Math.max(300,host.clientHeight||690);
  camera=new THREE.PerspectiveCamera(32,width/height,.1,100);
  camera.position.set(0,2.2,8.5);
  renderer=new THREE.WebGLRenderer({alpha:true,antialias:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2));
  renderer.setSize(width,height,false);
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.15;
  host.prepend(renderer.domElement);

  scene.add(new THREE.HemisphereLight(0xcceeff,0x2b1640,2.2));
  const key=new THREE.DirectionalLight(0xffffff,3.2);key.position.set(4,7,6);scene.add(key);
  const rim=new THREE.PointLight(0x66e9ff,18,12);rim.position.set(-4,3,2);scene.add(rim);

  new GLTFLoader().load('./models/piggy_bank.glb',gltf=>{
    piggy=gltf.scene;
    const box=new THREE.Box3().setFromObject(piggy);
    const size=new THREE.Vector3();box.getSize(size);
    const center=new THREE.Vector3();box.getCenter(center);
    piggy.position.sub(center);
    const scale=5.2/Math.max(size.x,size.y,size.z);
    piggy.scale.setScalar(scale);
    piggy.rotation.y=-0.18;
    scene.add(piggy);
    document.getElementById('modelFallback')?.remove();
  },xhr=>{
    if(xhr.total){
      const fallback=document.getElementById('modelFallback');
      if(fallback)fallback.textContent=`Р—Р°РІР°РЅС‚Р°Р¶РµРЅРЅСЏ 3D-РєРѕРїС–Р»РєРё ${Math.round(xhr.loaded/xhr.total*100)}%`;
    }
  },error=>{
    const fallback=document.getElementById('modelFallback');
    if(fallback)fallback.textContent='РџРѕРјРёР»РєР° 3D-РјРѕРґРµР»С–: '+(error?.message||String(error));
    console.error('piggy_bank GLB load error',error);
  });
  animate();
}

function makeBill(){
  const group=new THREE.Group();
  const mat=new THREE.MeshStandardMaterial({color:0x78bd63,roughness:.55,metalness:.08});
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(1.15,.045,.48),mat);group.add(mesh);
  const border=new THREE.Mesh(new THREE.BoxGeometry(.98,.052,.34),new THREE.MeshStandardMaterial({color:0xdff3ad,roughness:.6}));
  border.position.y=.012;group.add(border);
  group.rotation.set(Math.random()*1.2,Math.random()*Math.PI,Math.random()*1.2);
  group.position.set((Math.random()-.5)*2.4,5.3+Math.random()*1.2,(Math.random()-.5)*1.2);
  scene.add(group);falling.push({object:group,vy:-.025-Math.random()*.018,spin:(Math.random()-.5)*.08});
  if(falling.length>55){const old=falling.shift();scene.remove(old.object)}
}

function makeCoin(){
  const coin=new THREE.Mesh(new THREE.CylinderGeometry(.18,.18,.055,24),new THREE.MeshStandardMaterial({color:0xe8bb42,metalness:.78,roughness:.28}));
  coin.rotation.x=Math.PI/2;coin.position.set((Math.random()-.5)*2.2,5.4,(Math.random()-.5)*1.1);scene.add(coin);falling.push({object:coin,vy:-.032-Math.random()*.015,spin:.12});
  if(falling.length>55){const old=falling.shift();scene.remove(old.object)}
}

function animate(){
  requestAnimationFrame(animate);
  if(piggy)piggy.rotation.y=-0.18+Math.sin(performance.now()/1700)*.055;
  for(let i=falling.length-1;i>=0;i--){
    const item=falling[i];item.object.position.y+=item.vy;item.object.rotation.z+=item.spin*.025;
    if(item.object.position.y<-1.1){scene.remove(item.object);falling.splice(i,1)}
  }
  renderer.render(scene,camera);
}

window.addEventListener('wish:money',e=>{
  const amount=Number(e.detail.amount)||0;
  const count=Math.min(3,1+Math.floor(amount/15000));
  for(let i=0;i<count;i++)((falling.length+i)%5===0?makeCoin:makeBill)();
});
window.addEventListener('wish:reset',()=>{falling.splice(0).forEach(item=>scene?.remove(item.object));});
window.addEventListener('wish:started',()=>{init();requestAnimationFrame(resizeRenderer)});
if('ResizeObserver' in window){
  new ResizeObserver(()=>resizeRenderer()).observe(host);
}
init();

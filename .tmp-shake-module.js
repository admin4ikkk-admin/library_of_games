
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
  camera.position.set(0,.72,10.55);
  camera.lookAt(0,.72,0);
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
    const scale=4.78/Math.max(size.x,size.y,size.z);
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

function makeSignTexture(symbol, background, foreground){
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
  const ctx=canvas.getContext('2d');ctx.fillStyle=background;ctx.fillRect(0,0,512,512);
  ctx.strokeStyle=foreground;ctx.lineWidth=18;ctx.strokeRect(32,32,448,448);
  ctx.fillStyle=foreground;ctx.font='bold 260px Arial';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(symbol,256,270);
  const texture=new THREE.CanvasTexture(canvas);texture.colorSpace=THREE.SRGBColorSpace;return texture;
}

function makeBill(){
  const group=new THREE.Group();
  const faceTexture=makeSignTexture('$','#62cf54','#ffffff');
  const faceMat=new THREE.MeshStandardMaterial({map:faceTexture,emissive:0x2fbd43,emissiveIntensity:.18,roughness:.45});
  const edgeMat=new THREE.MeshStandardMaterial({color:0x3f9d45,roughness:.58});
  const body=new THREE.Mesh(new THREE.BoxGeometry(1.18,.075,.48),edgeMat);group.add(body);
  const front=new THREE.Mesh(new THREE.PlaneGeometry(1.12,.42),faceMat);front.position.z=.041;group.add(front);
  const back=front.clone();back.rotation.y=Math.PI;back.position.z=-.041;group.add(back);
  group.rotation.set(Math.random()*1.2,Math.random()*Math.PI,Math.random()*1.2);
  group.position.set((Math.random()-.5)*1.05,4.8+Math.random()*1.1,(Math.random()-.5)*.42);
  scene.add(group);falling.push({object:group,vy:-.028-Math.random()*.018,spin:(Math.random()-.5)*.065});
  if(falling.length>55){const old=falling.shift();scene.remove(old.object)}
}

function makeCoin(){
  const group=new THREE.Group();
  const edge=new THREE.Mesh(new THREE.CylinderGeometry(.23,.23,.055,32),new THREE.MeshStandardMaterial({color:0xf5a623,metalness:.72,roughness:.25}));
  edge.rotation.x=Math.PI/2;group.add(edge);
  const faceMat=new THREE.MeshStandardMaterial({map:makeSignTexture('в‚ї','#f5a623','#fff4ce'),metalness:.4,roughness:.28,emissive:0xb86a00,emissiveIntensity:.12});
  const face=new THREE.Mesh(new THREE.CircleGeometry(.21,32),faceMat);face.position.z=.031;group.add(face);
  const back=face.clone();back.position.z=-.031;back.rotation.y=Math.PI;group.add(back);
  group.position.set((Math.random()-.5)*1.2,5.1,(Math.random()-.5)*.45);
  group.rotation.set(Math.random()*Math.PI,Math.random()*Math.PI,Math.random()*Math.PI);
  scene.add(group);falling.push({object:group,vy:-.032-Math.random()* .018,spin:.12});
  if(falling.length>55){const old=falling.shift();scene.remove(old.object)}
}

function animate(){
  requestAnimationFrame(animate);
  if(piggy)piggy.rotation.y=(piggy.rotation.y+0.0038)%(Math.PI*2);
  for(let i=falling.length-1;i>=0;i--){
    const item=falling[i];item.object.position.y+=item.vy;item.object.rotation.z+=item.spin*.025;
    if(item.object.position.y<-2.2 || Math.abs(item.object.position.x)>2.9){scene.remove(item.object);falling.splice(i,1)}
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

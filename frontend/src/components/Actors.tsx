import {useEffect,useMemo,useRef} from 'react'
import {useFrame} from '@react-three/fiber'
import * as T from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import {Batch} from './model'
import {frames} from '../store/useSimStore'
import type {Pose,Snapshot,Vehicle} from '../types/sim'
export const lengths:Record<string,number>={motorcycle:2.1,auto:2.6,car:4.2,van:5,bus:10.5,truck:8.5,pedestrian:0}
function model(type:string,n:number,night:boolean){
 const b=new Batch(),len=lengths[type],wheel='#343c3b',glass='#476573'
 const car=['#faf7e9','#86aabb','#d57450','#72b7d6','#819392'][n%5]
 const w=({motorcycle:.8,auto:1.3,car:1.72,van:1.9,bus:2.48,truck:2.4} as Record<string,number>)[type]||.48
 if(type==='pedestrian'||type==='motorcycle'){
  const lift=type==='motorcycle'?.48:0
  if(lift){b.box(0,.47,0,.48,.35,1.65,['#b74736','#52595c','#4267aa'][n%3]);for(const z of [-.72,.72])b.part('ball',0,.29,z,.23,.57,.57,wheel)}
  b.box(0,.48+lift,0,.35,.8,.3,'#506273');b.box(0,1.03+lift,0,.47,.62,.33,['#c17143','#488180','#a94840','#eed68c'][n%4])
  b.part('ball',0,1.54+lift,-.02,.36,.45,.37,lift?'#464b50':'#aa7859')
 }else{
  const h=type==='bus'?1.9:type==='truck'?1.65:type==='auto'?1.1:.92
  b.box(0,.49,0,w*.93,.31,len*.92,wheel)
  b.box(0,.45+h*.39,0,w,h*.78,len*.97,type==='auto'?'#248447':type==='bus'?'#db823d':type==='truck'?'#107a76':type==='van'?'#eeeae0':car)
  if(type==='auto'){
   b.box(0,1.35,-.13,w*.87,.56,len*.73,glass);b.box(0,1.73,-.06,w*1.03,.25,len*.87,'#f0c82b')
  }else if(type==='car'){
   b.box(0,1.21,.11,w*.84,.52,len*.59,glass);b.box(0,1.51,.16,w*.79,.12,len*.48,car)
  }else if(type==='bus'){
   b.box(0,2.09,0,w*1.007,.74,len*.94,glass);b.box(0,2.54,0,w*1.02,.25,len*.98,'#f3e1b8')
   for(let z=-4.4;z<4.8;z+=1.17)b.box(0,2.09,z,w*1.018,.75,.09,'#efe2cb')
  }else{
   b.box(0,1.6,-len*.31,w*.92,.67,len*.29,glass);b.box(0,2,-len*.31,w,.15,len*.32,type==='truck'?'#14817f':'#eeeae0')
   b.box(0,1.57,len*.17,w,1.86,len*.64,type==='truck'?'#b6bfc0':'#f2f0e8')
   if(type==='truck')for(let z=-1;z<len*.47;z+=.55)b.box(0,1.6,z,w*1.02,1.65,.07,'#d1d6d2')
  }
  for(const side of [-1,1]){
   for(const z of [-len*.31,len*.3])b.part('ball',side*w*.46,.4,z,.28,.65,.65,wheel)
   b.box(side*w*.34,.79,-len*.49,w*.22,.17,.08,night?'#fff7af':'#eee6cb')
   b.box(side*w*.35,.78,len*.49,w*.17,.16,.08,'#c43a2c')
  }
 }
 const group=b.make(),parts:T.BufferGeometry[]=[]
 group.traverse(obj=>{
  if(!(obj instanceof T.InstancedMesh))return
  for(let i=0;i<obj.count;i++){
   const m=new T.Matrix4(),c=new T.Color();obj.getMatrixAt(i,m);obj.getColorAt(i,c)
   const geo=obj.geometry.index?obj.geometry.toNonIndexed():obj.geometry.clone()
   geo.applyMatrix4(m);geo.deleteAttribute('uv')
   const colors=new Float32Array(geo.attributes.position.count*3)
   for(let k=0;k<colors.length;k+=3)c.toArray(colors,k)
   geo.setAttribute('color',new T.BufferAttribute(colors,3));parts.push(geo)
  }obj.dispose();(obj.material as T.Material).dispose()
 })
 const merged=mergeGeometries(parts)!;parts.forEach(g=>g.dispose());return merged
}
export function Actors({s,night,inspect,selected}:{s:Snapshot;night:boolean;inspect:(id:string)=>void;selected:string}){
 const material=useMemo(()=>new T.MeshStandardMaterial({vertexColors:true,roughness:.73}),[])
 const groups=useMemo(()=>{
  const out=new Map<string,{mesh:T.InstancedMesh;ids:string[];count:number}>()
  for(const type of Object.keys(lengths))for(let n=0;n<5;n++){
   const mesh=new T.InstancedMesh(model(type,n,night),material,1024)
   mesh.count=0;mesh.castShadow=mesh.receiveShadow=true;mesh.frustumCulled=false
   out.set(type+n,{mesh,ids:[],count:0})
  }return out
 },[night,material])
 useEffect(()=>()=>{groups.forEach(g=>{g.mesh.geometry.dispose();g.mesh.dispose()})},[groups])
 const prev=useMemo(()=>new Map<string,Pose>([...(frames.previous?.vehicles||[]),...(frames.previous?.pedestrians||[])].map(v=>[v.id,v])),[s.tick,s.control.seed])
 const ring=useRef<T.Mesh>(null),obj=useMemo(()=>new T.Object3D(),[])
 const glow=useRef<T.InstancedMesh>(null),pulse=useRef<T.InstancedMesh>(null)
 useFrame(()=>{
  const t=Math.min(1,(performance.now()-frames.time)*s.control.speed/1000)
  let lights=0,born=0
  for(const g of groups.values())g.count=0
  if(ring.current)ring.current.visible=false
  function draw(v:Pose,type:string){
   const old=prev.get(v.id)||v,delta=((v.angle-old.angle+540)%360)-180,a=-(old.angle+delta*t)*Math.PI/180
   const x=old.x+(v.x-old.x)*t+Math.sin(a)*lengths[type]/2,z=-old.y-(v.y-old.y)*t+Math.cos(a)*lengths[type]/2
   const g=groups.get(type+(Number(v.id.slice(1))%5))!
   if(g.count>=g.mesh.instanceMatrix.count)return
   obj.position.set(x,type==='pedestrian'?.16+.045*Math.abs(Math.sin((s.tick+t)*6))*Math.min(1,v.speed):.035,z);obj.rotation.set(0,a,0);obj.scale.setScalar(1);obj.updateMatrix()
   g.mesh.setMatrixAt(g.count,obj.matrix);g.ids[g.count++]=v.id
   if(selected===v.id&&ring.current){ring.current.visible=true;ring.current.position.set(x,.09,z)}
   if(frames.stepped&&t<1&&(v as Vehicle).isNew&&pulse.current&&born<256){obj.position.set(x,.095,z);obj.rotation.set(-Math.PI/2,0,0);obj.scale.setScalar(1+t);obj.updateMatrix();pulse.current.setMatrixAt(born++,obj.matrix)}
   if(night&&glow.current&&type!=='pedestrian'&&lights<2046){
    for(const side of [-1,1]){
     const brake=side===1
     if(brake&&!(v as Vehicle).isBraking&&v.speed>=.5)continue
     const d=side*(lengths[type]/2+.5)
     obj.position.set(x+Math.sin(a)*d,.07,z+Math.cos(a)*d);obj.rotation.set(-Math.PI/2,0,0);obj.scale.set(1,brake?.7:1.6,1);obj.updateMatrix()
     glow.current.setMatrixAt(lights,obj.matrix);glow.current.setColorAt(lights++,new T.Color(brake?'#ff3928':'#ffe7a9'))
    }
   }
  }
  for(const v of s.vehicles)draw(v,v.type)
  for(const p of s.pedestrians)draw(p,'pedestrian')
  groups.forEach(g=>{g.mesh.count=g.count;g.mesh.instanceMatrix.needsUpdate=true})
  if(glow.current){glow.current.count=lights;glow.current.instanceMatrix.needsUpdate=true;if(glow.current.instanceColor)glow.current.instanceColor.needsUpdate=true}
  if(pulse.current){pulse.current.count=born;pulse.current.instanceMatrix.needsUpdate=true}
 })
 return <>{[...groups].map(([key,g])=><primitive key={key} object={g.mesh} onClick={(e:{stopPropagation:()=>void;instanceId:number})=>{if(!key.startsWith('pedestrian')){e.stopPropagation();inspect(g.ids[e.instanceId])}}}/>)}<mesh ref={ring} rotation-x={-Math.PI/2}><ringGeometry args={[2.15,2.4,40]}/><meshBasicMaterial color="#02a897"/></mesh><instancedMesh ref={glow} args={[undefined,undefined,2048]} frustumCulled={false}><circleGeometry args={[1,12]}/><meshBasicMaterial transparent opacity={.28} depthWrite={false}/></instancedMesh><instancedMesh ref={pulse} args={[undefined,undefined,256]} frustumCulled={false}><ringGeometry args={[2,2.2,32]}/><meshBasicMaterial color="#32d6b9"/></instancedMesh></>
}

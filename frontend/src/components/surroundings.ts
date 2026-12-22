import { garden, shadeTree } from "./landscape";
import * as T from "three";
import type { Geometry, Point } from "../types/sim";
import { Batch, segment } from "./model";

// Join opposite carriageways at each SUMO boundary to one continuous road.
export function surroundings(geo: Geometry, batch: Batch, roads: Batch, night: boolean) {
  const paths: Point[][] = [];
  const lamps: Point[] = [];
  for (const lane of geo.lanes.filter(l => l.index === 1 && !(l.junction in geo.junctions))) {
    const inbound = geo.lanes.find(l => l.index === 1 && l.edgeId === lane.edgeId.split("-").reverse().join("-"));
    if (!inbound) continue;
    const x = (lane.stopLine[0] + inbound.shape[0][0]) / 2;
    const y = (lane.stopLine[1] + inbound.shape[0][1]) / 2;
    const [dx,dy] = lane.tangent;
    const path: Point[] = [];
    const bend = lane.junction === "NE" ? -1 : Math.sign(x || y);
    for (let step=0; step<=75; step++) {
      const t = step * 12;
      const curve = bend * 28 * (1 - Math.cos(t / 100));
      const p: Point = [x+dx*t-dy*curve,y+dy*t+dx*curve];
      path.push(p);
      if (!step) continue;
      const q=path[step-1], length=Math.hypot(p[0]-q[0],p[1]-q[1]);
      const nx=-(p[1]-q[1])/length, ny=(p[0]-q[0])/length;
      const offset=(v: Point, n: number): Point => [v[0]+nx*n,v[1]+ny*n];
      segment(roads,q,p,14.2,.09,-.045,"#363d42");
      for(const side of [-1,1]) {
        segment(batch,offset(q,side*8.5),offset(p,side*8.5),2.8,.18,0,"#cbbda9");
        segment(batch,offset(q,side*3.8),offset([(q[0]+p[0])/2,(q[1]+p[1])/2],side*3.8),.13,.025,.022,"#e3dfcb");
      }
      segment(batch,q,p,.22,.025,.025,"#d1b978");
      if(step%3===1 && t<480) lamps.push(offset(p,8));
    }
    paths.push(path);
  }
  // Cover crossing kerbs and lane stripes with a continuous junction surface.
  for(let i=0;i<paths.length;i++) for(let j=0;j<i;j++) {
    const first=paths[i], second=paths[j];
    for(let a=1;a<first.length;a++) for(let b=1;b<second.length;b++) {
      const [x,y]=first[a-1], [u,v]=second[b-1];
      const dx=first[a][0]-x,dy=first[a][1]-y;
      const ex=second[b][0]-u,ey=second[b][1]-v,det=dx*ey-dy*ex;
      if(Math.abs(det)<.001) continue;
      const t=((u-x)*ey-(v-y)*ex)/det, s=((u-x)*dy-(v-y)*dx)/det;
      if(t<0 || t>=1 || s<0 || s>=1) continue;
      const extension=11*Math.hypot(ex,ey)*Math.hypot(dx,dy)/Math.abs(det);
      for(const [ax,ay] of [[dx,dy],[ex,ey]]) {
        const scale=extension/Math.hypot(ax,ay);
        segment(roads,[x+t*dx-ax*scale,y+t*dy-ay*scale],[x+t*dx+ax*scale,y+t*dy+ay*scale],14.2,.025,.098,"#363d42");
      }
    }
  }
  for(const [x,y] of lamps) {
    batch.part("cylinder",x,3.2,-y,.15,6.4,.15,"#767d78");
    batch.box(x,6.45,-y,1.5,.18,.55,night?"#ffd895":"#d2d3c9");
  }
  // Deterministic parcels keep the neighbourhood identical between camera modes.
  let seed=8741;
  const random=() => ((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const clear=(x:number,y:number,r:number) => paths.every(path=>path.every(([u,v])=>Math.hypot(x-u,y-v)>r+12));
  for(let u=-520;u<=520;u+=32) for(let v=-450;v<=450;v+=33) {
    const x=u+random()*9, y=v+random()*10;
    if(Math.abs(x)<220 && Math.abs(y)<89 || !clear(x,y,14)) continue;
    const w=10+random()*10,d=9+random()*10;
    if(random()<.32) {
      const seed=Math.floor(random()*1000);
      if(Math.abs(x)<320 && Math.abs(y)<190 && seed%3===0) garden(batch,x,-y,seed);
      else shadeTree(batch,x,-y,seed,6+random()*3);
      continue;
    }
    const floors=1+Math.floor(random()*4), h=floors*3;
    const wall=["#c9ad91","#b28370","#93a99a","#cdba97","#a0aeb3"][Math.floor(random()*5)];
    batch.box(x,.04,-y,w+4,.14,d+4,"#bba995");
    batch.box(x,h/2,-y,w,h,d,wall);
    batch.box(x,h+.14,-y,w+.6,.35,d+.6,"#cec4af");
    batch.part("cylinder",x+w*.25,h+1,-y,1.8,1.7,1.8,"#565d5b");
    for(let f=0;f<floors;f++) for(const side of [-1,1])
      batch.box(x,2+f*3,-y+side*d/2,w*.72,1.1,.13,night && f%2 ? "#debf85":"#647676");
  }
  for(let i=0;i<34;i++) {
    const a=i*2*Math.PI/34, radius=790+random()*120;
    batch.part("ball",Math.cos(a)*radius,-48,Math.sin(a)*radius,180+random()*210,125+random()*96,190+random()*85,"#809783",a);
  }
}

export function groundMaterial(night: boolean) {
  const mat=new T.MeshStandardMaterial({color:night?"#626e59":"#80965f",roughness:1});
  mat.onBeforeCompile=shader=>{
    shader.vertexShader="varying vec2 terrainXY;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nterrainXY=position.xy;");
    shader.fragmentShader=`varying vec2 terrainXY;
      float fieldHash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
      float fieldNoise(vec2 p){
        vec2 cell=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(fieldHash(cell),fieldHash(cell+vec2(1,0)),f.x),
                   mix(fieldHash(cell+vec2(0,1)),fieldHash(cell+vec2(1)),f.x),f.y);
      }
      `+shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
      float growth=.50*fieldNoise(terrainXY*.045)+.32*fieldNoise(terrainXY*.16)+.18*fieldNoise(terrainXY*.69);
      diffuseColor.rgb*=mix(vec3(.65,.78,.70),vec3(1.30,1.09,.85),smoothstep(.22,.78,growth));
      `);
  };
  return mat;
}

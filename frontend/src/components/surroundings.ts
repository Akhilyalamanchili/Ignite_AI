import { garden, shadeTree } from "./landscape";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Geometry, Point } from "../types/sim";
import { Batch, segment } from "./model";

// Local +X points from the kerb towards the carriageway.
const reach = 2.45, lensHeight = 8.35;
function lampFrame() {
  const arm = new T.QuadraticBezierCurve3(
    new T.Vector3(0, 7.45, 0),
    new T.Vector3(0, 8.48, 0),
    new T.Vector3(reach, 8.48, 0),
  );
  const parts = [
    new T.CylinderGeometry(.16, .21, .55, 12).translate(0, .275, 0),
    new T.CylinderGeometry(.074, .125, 7, 12).translate(0, 4, 0),
    new T.TubeGeometry(arm, 10, .075, 8),
    new T.SphereGeometry(1, 16, 8).scale(.74, .135, .34).translate(reach, 8.49, 0),
  ];
  const frame = mergeGeometries(parts);
  parts.forEach(part => part.dispose());
  return frame;
}

// Shared geometry survives day/night changes. Each layer costs one instanced draw.
const fixture = lampFrame();
const lens = new T.SphereGeometry(1, 16, 8)
  .scale(.61, .095, .285).translate(reach, lensHeight, 0);
// Clear the lane paint while keeping the glow below the raised kerb.
const poolHeight = .045;
const beamHeight = lensHeight - poolHeight;
const beam = new T.CylinderGeometry(.28, 5.6, beamHeight, 24, 1, true)
  .translate(reach, poolHeight + beamHeight / 2, 0);
// The long axis follows the street, including on curved approaches.
const pool = new T.CircleGeometry(1, 32).scale(7, 11, 1).rotateX(-Math.PI / 2)
  .translate(reach, poolHeight, 0);

function glowMaterial(isBeam: boolean) {
  return new T.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: T.AdditiveBlending,
    toneMapped: false,
    vertexShader: `
      varying vec2 coords;
      varying float facing;
      varying float distanceFade;
      void main() {
        vec4 p = modelViewMatrix * instanceMatrix * vec4(position, 1.);
        vec3 n = normalMatrix * mat3(instanceMatrix) * normal;
        facing = dot(normalize(n), normalize(-p.xyz));
        coords = uv;
        distanceFade = 1. - smoothstep(380., 960., -p.z);
        gl_Position = projectionMatrix * p;
      }
    `,
    fragmentShader: `
      varying vec2 coords;
      varying float facing;
      varying float distanceFade;
      void main() {
        ${isBeam ? `
          float edge = smoothstep(0., .85, facing);
          float alpha = edge * smoothstep(0., .24, coords.y)
                      * (.038 + .20 * pow(coords.y, 4.));
        ` : `
          vec2 offset = coords * 2. - 1.;
          float alpha = .34 * (1. - smoothstep(0., 1., length(offset)));
        `}
        gl_FragColor = vec4(.72, .84, 1., alpha * distanceFade);
        #include <colorspace_fragment>
      }
    `,
  });
}

export function addStreetlights(group: T.Group, lamps: T.Matrix4[], night: boolean) {
  if (!lamps.length) return;
  function layer(geometry: T.BufferGeometry, material: T.Material) {
    const mesh = new T.InstancedMesh(geometry, material, lamps.length);
    lamps.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
    group.add(mesh);
    return mesh;
  }
  const metal = layer(fixture, new T.MeshStandardMaterial({
    color: "#939da6", metalness: .55, roughness: .38,
  }));
  metal.castShadow = metal.receiveShadow = true;
  layer(lens, new T.MeshStandardMaterial({
    color: night ? "#f4f8ff" : "#d2d3c9",
    emissive: night ? "#f4f8ff" : "#000000",
    toneMapped: !night,
  }));
  if (night) {
    layer(beam, glowMaterial(true));
    layer(pool, glowMaterial(false));
  }
}

export function lampPlacement([x, y]: Point, towardX: number, towardY: number) {
  return new T.Matrix4().makeRotationY(Math.atan2(towardY, towardX)).setPosition(x, 0, -y);
}

// Join opposite carriageways at each SUMO boundary to one continuous road.
export function surroundings(geo: Geometry, batch: Batch, roads: Batch, night: boolean) {
  const paths: Point[][] = [];
  const lamps: T.Matrix4[] = [];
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
      segment(roads,q,p,14.2,.09,-.045,"#333639");
      const sub = (p0: Point, p1: Point, f: number): Point => [p0[0]+(p1[0]-p0[0])*f, p0[1]+(p1[1]-p0[1])*f];
      for(const side of [-1,1]) {
        segment(batch,offset(q,side*7.55),offset(p,side*7.55),.82,.10,0,"#636561");
        segment(batch,offset(q,side*3.8),offset([(q[0]+p[0])/2,(q[1]+p[1])/2],side*3.8),.13,.025,.022,"#ecece6");
        segment(batch,offset(q,side*6.85),offset(p,side*6.85),.11,.025,.022,"#e0e0da");
        segment(batch,offset(q,side*0.55),offset(p,side*0.55),.11,.025,.022,"#e0e0da");
        for(let k=0;k<8;k++) {
          const c = k%2===0 ? "#cbcbc5" : "#232629";
          segment(batch,offset(sub(q,p,k/8),side*7.15),offset(sub(q,p,(k+1)/8),side*7.15),.16,.16,.02,c);
        }
      }
      for(let k=0;k<8;k++) {
        segment(batch,sub(q,p,k/8),sub(q,p,(k+1)/8),.44,.22,.10,k%2===0?"#cbcbc5":"#232629");
      }
      if (step % 3 === 1 && t < 480) {
        const side = step % 6 === 1 ? 1 : -1;
        lamps.push(lampPlacement(offset(p, side * 7.8), -side * nx, -side * ny));
      }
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
        segment(roads,[x+t*dx-ax*scale,y+t*dy-ay*scale],[x+t*dx+ax*scale,y+t*dy+ay*scale],14.2,.025,.098,"#333639");
      }
    }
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
    const floors=1+Math.floor(random()*4), h=floors*3.1;
    const wall=["#c7b8a3","#a67c68","#859891","#cfc4b0","#8c9ca6","#b8a995"][Math.floor(random()*6)];
    const trim="#d8d1c4";
    // Subtle dark concrete plot pad
    batch.box(x,.03,-y,w+3.6,.09,d+3.6,"#6c6e6a");
    // Plinth foundation
    batch.box(x,.32,-y,w+.6,.64,d+.6,"#575a58");
    // Main facade
    batch.box(x,h/2+.3,-y,w,h,d,wall);
    // Roof cornice ledge & recessed dark tar roof
    batch.box(x,h+.42,-y,w+.55,.32,d+.55,trim);
    batch.box(x,h+.60,-y,w-.7,.12,d-.7,"#4e5250");
    // Parapet walls for crisp 3D rooftop shadow
    for(const side of [-1,1]) {
      batch.box(x,h+.82,-y+side*(d/2-.12),w,.44,.22,wall);
      batch.box(x+side*(w/2-.12),h+.82,-y,.22,.44,d,wall);
    }
    // Rooftop staircase room + water tank
    batch.box(x-w*.2,h+1.45,-y-d*.15,w*.32,1.65,d*.36,"#b6afa2");
    batch.box(x-w*.2,h+2.32,-y-d*.15,w*.36,.16,d*.40,"#5b5e5c");
    batch.part("cylinder",x+w*.24,h+1.28,-y+d*.14,1.6,1.4,1.6,"#444b4f");
    // Windows on all 4 facades
    const winColor = (f: number, k: number) => night && (f+k)%2===0 ? "#ffd98a" : "#3a4d5c";
    for(let f=0;f<floors;f++) {
      const wy = 2.0+f*3.1;
      for(const side of [-1,1]) {
        // Front / back windows
        for(const k of [-1,0,1]) {
          batch.box(x+k*w*.28,wy,-y+side*(d/2+.04),w*.19,1.15,.10,winColor(f,k));
          batch.box(x+k*w*.28,wy-.64,-y+side*(d/2+.09),w*.22,.10,.16,trim);
        }
        // Left / right windows
        for(const k of [-1,1]) {
          batch.box(x+side*(w/2+.04),wy,-y+k*d*.24,.10,1.15,d*.26,winColor(f,k+1));
          batch.box(x+side*(w/2+.09),wy-.64,-y+k*d*.24,.16,.10,d*.30,trim);
        }
      }
    }
  }
  for(let i=0;i<34;i++) {
    const a=i*2*Math.PI/34, radius=790+random()*120;
    batch.part("ball",Math.cos(a)*radius,-48,Math.sin(a)*radius,180+random()*210,125+random()*96,190+random()*85,night?"#203024":"#354f38",a);
  }
  return lamps;
}

export function groundMaterial(night: boolean) {
  const mat=new T.MeshStandardMaterial({color:night?"#1b2e1d":"#2d522c",roughness:0.96,metalness:0});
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
      float macro=.55*fieldNoise(terrainXY*.032)+.30*fieldNoise(terrainXY*.11)+.15*fieldNoise(terrainXY*.38);
      float blade=.60*fieldNoise(terrainXY*1.35)+.40*fieldNoise(terrainXY*3.2);
      vec3 darkTurf=vec3(.58,.68,.54);
      vec3 richGrass=vec3(.92,1.02,.82);
      vec3 warmPatch=vec3(1.12,1.05,.78);
      vec3 tone=mix(darkTurf,richGrass,smoothstep(.20,.72,macro));
      tone=mix(tone,warmPatch,smoothstep(.68,.95,macro)*.45);
      diffuseColor.rgb*=tone*mix(.86,1.10,blade);
      `);
  };
  return mat;
}

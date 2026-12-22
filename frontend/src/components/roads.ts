import type { Geometry, Lane, Point } from "../types/sim";
import { along, Batch, segment } from "./model";
import type { MeshStandardMaterial } from "three";

export function approachMarkings(batch: Batch, lane: Lane, geo: Geometry) {
  const junction = geo.junctions[lane.junction];
  if (!junction) return;
  const movements = new Set(Object.values(junction.links)
    .filter(link => link.fromLane === lane.id).map(link => link.direction.toLowerCase()));
  const point = (forward: number, left: number): Point =>
    along(lane, 1 + (forward - 11) / lane.length, left);
  function stripe(f: number, l: number, endF: number, endL: number, width = .18) {
    segment(batch,point(f,l),point(endF,endL),width,.016,.028,"#e9e6d7");
  }
  if (movements.size) stripe(-2,0,.55,0,.22);
  if (movements.has("s")) {
    stripe(.45,0,1.8,0,.22);
    for (const side of [-1,1]) stripe(1.8,0,.78,.38*side);
  }
  for (const [direction,side] of [["l",1],["r",-1]] as const) {
    if (!movements.has(direction)) continue;
    stripe(-.55,0,.4,.6*side);
    stripe(.4,.6*side,.4,1.12*side);
    stripe(.4,1.12*side,.79,.76*side,.15);
    stripe(.4,1.12*side,.01,.76*side,.15);
  }
  if (lane.index !== 1) return;
  const angle = -Math.atan2(...lane.tangent);
  for (const distance of [6.5,32]) {
    const [x,y] = along(lane,1-distance/lane.length,1.39);
    batch.box(x,.018,-y,.38,.027,.72,"#555955",angle);
    for(let i=0;i<6;i++) {
      const [u,v]=along(lane,1-(distance-.25+i*.1)/lane.length,1.39);
      batch.box(u,.034,-v,.26,.012,.044,"#2b302f",angle);
    }
  }
}

// World coordinates keep the aggregate continuous through the junction polygons.
// Filter fine grain by screen footprint to avoid flicker in the overhead camera.
export function asphaltFinish(material: MeshStandardMaterial) {
  material.roughness = .91;
  material.onBeforeCompile = shader => {
    shader.vertexShader = "varying vec2 pavement; varying float wheelWear;\n" +
      shader.vertexShader.replace("#include <project_vertex>",`
        vec4 roadVertex = vec4(transformed,1.);
        wheelWear = 0.;
        #ifdef USE_INSTANCING
          float width = length(instanceMatrix[0].xyz);
          if(width>3.1 && width<3.4) wheelWear=transformed.x;
          roadVertex=instanceMatrix*roadVertex;
        #endif
        pavement=(modelMatrix*roadVertex).xz;
        #include <project_vertex>`);
    shader.fragmentShader = `varying vec2 pavement; varying float wheelWear;
      float stone(vec2 cell) {return fract(sin(dot(mod(cell,1024.),vec2(12.9898,78.233)))*43758.5453);}
      float roadNoise(vec2 p) {
        vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(stone(i),stone(i+vec2(1,0)),f.x),mix(stone(i+vec2(0,1)),stone(i+vec2(1)),f.x),f.y);
      }
      `+shader.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
        float closeDetail=1.-smoothstep(.02,.19,length(fwidth(pavement)));
        float wear=1.-smoothstep(.03,.15,abs(abs(wheelWear)-.27));
        float patchVar=(roadNoise(pavement*.09)-.5)*.16+(roadNoise(pavement*.31)-.5)*.12;
        float grit=(roadNoise(pavement*16.)-.5)*.22*closeDetail+(roadNoise(pavement*42.)-.5)*.14*closeDetail;
        diffuseColor.rgb *= clamp(.96+patchVar+grit-.13*wear,.68,1.22);`);
  };
}

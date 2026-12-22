import { approachMarkings, asphaltFinish } from "./roads";
import { garden, shadeTree } from "./landscape";
import { addStreetlights, lampPlacement, surroundings } from "./surroundings";
// All procedural geometry is batched by primitive. Heading zero faces local -Z.
import * as T from "three";
import type { Geometry, Point, Lane } from "../types/sim";
function coachwork(sections: number[][]) {
  const vertices: number[] = [], indices: number[] = [];
  for (const [z,width,bottom,top] of sections) {
    const bevel = Math.min(.09,(top-bottom)/3);
    for (const [x,y] of [[-.82,bottom],[-1,bottom+bevel],[-1,top-bevel],[-.8,top],[.8,top],[1,top-bevel],[1,bottom+bevel],[.82,bottom]])
      vertices.push(x*width/2,y,z);
  }
  for(let j=0;j+1<sections.length;j++) for(let k=0;k<8;k++) {
    const a=8*j+k,b=8*j+(k+1)%8;
    indices.push(a,a+8,b,b,a+8,b+8);
  }
  const end=8*(sections.length-1);
  for(let k=1;k<7;k++) indices.push(0,k,k+1,end,end+k+1,end+k);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute("position",new T.Float32BufferAttribute(vertices,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
function leafCluster() {
  const geometry = new T.IcosahedronGeometry(.5, 2);
  const points = geometry.getAttribute("position");
  const shades: number[] = [];
  for (let i=0;i<points.count;i++) {
    const x=points.getX(i), y=points.getY(i), z=points.getZ(i);
    const grain=Math.sin(x*26+y*17)*Math.cos(z*21-x*11);
    const scale=1+.13*grain;
    points.setXYZ(i,x*scale,y*scale,z*scale);
    const tone=.78+.18*y+.12*grain;
    shades.push(tone,tone,tone);
  }
  geometry.setAttribute("color",new T.Float32BufferAttribute(shades,3));
  geometry.computeVertexNormals();
  return geometry;
}
const primitives = {
  leaves: leafCluster(),
  roof: new T.ConeGeometry(.7071,1,4).rotateY(Math.PI/4),
  body: coachwork([[-.5,.82,-.35,.12],[-.43,.98,-.47,.29],[-.2,1,-.5,.46],[.27,1,-.5,.46],[.45,.96,-.44,.29],[.5,.85,-.32,.18]]),
  cabin: coachwork([[-.5,.96,-.5,-.39],[-.24,.83,-.5,.43],[.2,.83,-.5,.5],[.5,.95,-.5,-.32]]),
  tire: new T.CylinderGeometry(.5,.5,1,16).rotateZ(Math.PI/2),
  box: new T.BoxGeometry(),
  ball: new T.IcosahedronGeometry(0.5, 1),
  cylinder: new T.CylinderGeometry(0.5, 0.5, 1, 10),
  cone: new T.ConeGeometry(0.5, 1, 10),
};
type Kind = keyof typeof primitives;
type Part = { matrix: T.Matrix4; color: T.Color };
const dummy = new T.Object3D();
export class Batch {
  parts: Partial<Record<Kind, Part[]>> = {};
  part(
    kind: Kind,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: string,
    angle = 0,
  ) {
    dummy.position.set(x, y, z);
    dummy.rotation.set(0, angle, 0);
    dummy.scale.set(w, h, d);
    dummy.updateMatrix();
    (this.parts[kind] ??= []).push({
      matrix: dummy.matrix.clone(),
      color: new T.Color(color),
    });
  }
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    c: string,
    a = 0,
  ) {
    this.part("box", x, y, z, w, h, d, c, a);
  }
  make() {
    const group = new T.Group();
    for (const [kind, parts] of Object.entries(this.parts) as [
      Kind,
      Part[],
    ][]) {
      const mesh = new T.InstancedMesh(
        primitives[kind],
        new T.MeshStandardMaterial({ roughness: 0.86, vertexColors: kind === "leaves" }),
        parts.length,
      );
      parts.forEach((p, i) => {
        mesh.setMatrixAt(i, p.matrix);
        mesh.setColorAt(i, p.color);
      });
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}
export function segment(
  b: Batch,
  p: Point,
  q: Point,
  width: number,
  height: number,
  level: number,
  color: string,
) {
  const dx = q[0] - p[0],
    dy = q[1] - p[1];
  b.box(
    (p[0] + q[0]) / 2,
    level,
    -(p[1] + q[1]) / 2,
    width,
    height,
    Math.hypot(dx, dy),
    color,
    -Math.atan2(dx, dy),
  );
}
export function along(l: Lane, t: number, offset = 0): Point {
  const [x, y] = l.shape[0],
    [u, v] = l.stopLine,
    [dx, dy] = l.tangent;
  return [x + (u - x) * t - dy * offset, y + (v - y) * t + dx * offset];
}
function finishRoad(material: T.MeshStandardMaterial, night: boolean) {
  asphaltFinish(material);
  // Keep shaded asphalt distinct from the surrounding terrain between lamps.
  if (night) material.emissive.set("#101621");
}
function polygon(
  group: T.Group,
  points: Point[],
  height: number,
  color: string,
  night = false,
) {
  const s = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
  const mesh = new T.Mesh(
    new T.ShapeGeometry(s),
    new T.MeshStandardMaterial({ color, side: T.DoubleSide }),
  );
  if (color === asphalt) finishRoad(mesh.material, night);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = height;
  mesh.receiveShadow = true;
  group.add(mesh);
}
const asphalt = "#333639",
  paint = "#ecece6",
  kerbWhite = "#c4c4be",
  kerbBlack = "#1d1f22";
export function district(g: Geometry, night: boolean) {
  const group = new T.Group(),
    b = new Batch(),
    roads = new Batch();
  const lamps = surroundings(g, b, roads, night);
  for (const l of g.lanes) {
    segment(
      roads,
      l.shape[0],
      l.stopLine,
      l.width + 0.02,
      0.08,
      -0.04,
      asphalt,
    );
    if (l.index === 1) {
      for (let i = 2; i < l.length - (l.junction in g.junctions ? 18 : 3); i += 7)
        segment(
          b,
          along(l, i / l.length, -1.6),
          along(l, (i + 3.2) / l.length, -1.6),
          0.14,
          0.025,
          0.023,
          paint,
        );
      if (l.junction in g.junctions)
        segment(b,along(l,1-15/l.length,-1.6),along(l,1,-1.6),.14,.025,.023,paint);
      segment(
        b,
        along(l, 0, 1.52),
        along(l, 1, 1.52),
        0.11,
        0.025,
        0.024,
        "#dedbcf",
      );
    } else {
      segment(
        b,
        along(l, 0, -1.51),
        along(l, 1, -1.51),
        0.13,
        0.025,
        0.025,
        paint,
      );
    }
    approachMarkings(b,l,g);
    if (l.junction in g.junctions)
      segment(
        b,
        along(l, 0.99, 1.48),
        along(l, 0.99, -1.48),
        0.32,
        0.03,
        0.028,
        paint,
      );
  }
  for (const m of g.anchors.medians) {
    const [a, q] = m.shape;
    const dx = q[0] - a[0],
      dy = q[1] - a[1],
      len = Math.hypot(dx, dy),
      ang = -Math.atan2(dx, dy),
      nx = -dy / len,
      ny = dx / len;
    // Alternating black & white concrete median kerb blocks (Indian corridor style)
    const blockLen = 1.05;
    let idx = 0;
    for (let d = 0; d < len; d += blockLen, idx++) {
      const d1 = Math.min(len, d + blockLen);
      const p0: Point = [a[0] + (dx * d) / len, a[1] + (dy * d) / len];
      const p1: Point = [a[0] + (dx * d1) / len, a[1] + (dy * d1) / len];
      segment(b, p0, p1, m.width, 0.30, 0.14, idx % 2 === 0 ? kerbWhite : kerbBlack);
    }
    // Inner soil/concrete cap strip
    segment(b, a, q, Math.max(0.28, m.width * 0.56), 0.08, 0.31, "#6f736d");
    // Rounded median nose caps
    for (const p of [a, q]) {
      b.part("cylinder", p[0], 0.14, -p[1], m.width, 0.30, m.width, kerbWhite);
      b.part("cylinder", p[0], 0.31, -p[1], m.width * 0.65, 0.06, m.width * 0.65, "#f59e0b");
    }
    // Galvanized steel median guardrail + dark green anti-glare paddles on longer medians
    if (len > 14) {
      for (const side of [-1, 1]) {
        const railOffset = side * Math.min(0.24, m.width * 0.26);
        const r0: Point = [a[0] + nx * railOffset + (dx * 1.4) / len, a[1] + ny * railOffset + (dy * 1.4) / len];
        const r1: Point = [q[0] + nx * railOffset - (dx * 1.4) / len, q[1] + ny * railOffset - (dy * 1.4) / len];
        segment(b, r0, r1, 0.06, 0.18, 0.72, "#c6ccd0");
      }
      for (let d = 2; d < len - 2; d += 3.2) {
        const px = a[0] + (dx * d) / len,
          py = a[1] + (dy * d) / len;
        b.box(px, 0.56, -py, 0.12, 0.50, 0.10, "#687075", ang);
      }
      for (let d = 1.6; d < len - 1.6; d += 1.6) {
        const px = a[0] + (dx * d) / len,
          py = a[1] + (dy * d) / len;
        b.box(px, 1.05, -py, 0.08, 0.42, 0.24, "#1e4b2e", ang);
      }
    }
  }
  for (const [x, y] of g.anchors.refuges) {
    b.part("cylinder", x, 0.07, -y, 0.86, 0.12, 0.86, "#4e504c");
    b.part("cylinder", x, 0.11, -y, 0.68, 0.08, 0.68, "#c2c3bc");
  }
  for (const j of Object.values(g.junctions))
    polygon(group, j.polygon, 0.003, asphalt, night);
  // Keep exact SUMO walking-area polygons so every junction corner joins flush
  // with both sidewalks, kerbs, and pedestrian crossing tactile strips.
  for (const a of g.walkingAreas) polygon(group, a.shape, 0.095, "#636561");
  for (const l of g.sidewalks) {
    const sw = 1.25;
    const roadEdge = -l.width * 0.5;
    const centerOffset = roadEdge + sw * 0.5;
    segment(
      b,
      along(l, 0, centerOffset),
      along(l, 1, centerOffset),
      sw,
      0.16,
      0.015,
      "#636561",
    );
    for (let i = 0; i < l.length; i += 2.1) {
      segment(
        b,
        along(l, i / l.length, roadEdge + 0.04),
        along(l, i / l.length, roadEdge + sw),
        0.025,
        0.01,
        0.10,
        "#4e504c",
      );
      segment(
        b,
        along(l, i / l.length, roadEdge + 0.06),
        along(l, Math.min(1, (i + 1.05) / l.length), roadEdge + 0.06),
        0.15,
        0.17,
        0.02,
        kerbWhite,
      );
      segment(
        b,
        along(l, Math.min(1, (i + 1.05) / l.length), roadEdge + 0.06),
        along(l, Math.min(1, (i + 2.1) / l.length), roadEdge + 0.06),
        0.15,
        0.17,
        0.02,
        kerbBlack,
      );
    }
  }
  for (const c of g.crossings) {
    const p = c.shape[0],
      q = c.shape.at(-1)!,
      dx = q[0] - p[0],
      dy = q[1] - p[1],
      len = Math.hypot(dx, dy),
      ang = -Math.atan2(dx, dy);
    for (let d = 0.5; d < len; d += 1.05)
      b.box(
        p[0] + (dx * d) / len,
        0.037,
        -p[1] - (dy * d) / len,
        c.width,
        0.035,
        0.54,
        paint,
        ang,
      );
    for (const k of [0, 1])
      b.box(
        p[0] + dx * k,
        0.155,
        -p[1] - dy * k,
        c.width,
        0.04,
        0.85,
        "#f2c94c",
        ang,
      );
  }
  const gardenLot = (i: number) => (i * 13 + 3) % 17 < 4;
  const walls = [
      "#d6bb95", "#bb8469", "#8aa89e", "#d4c7aa", "#a8b9bc", "#d4a68d", "#bba971",
    ],
    awn = ["#bb6947", "#4a8b80", "#c49c55", "#7c95a2"];
  // Give buildings paved frontages and access to the nearest street.
  for (const [x,y] of g.anchors.buildings) {
    let distance = Infinity;
    let entrance: Point = [x,y];
    for (const l of g.sidewalks) {
      const [sx,sy]=l.shape[0], [dx,dy]=l.tangent;
      const t=Math.max(0, Math.min(l.length,(x-sx)*dx+(y-sy)*dy));
      const point: Point=[sx+t*dx,sy+t*dy];
      const gap=Math.hypot(x-point[0],y-point[1]);
      if(gap<distance) {distance=gap; entrance=point;}
    }
    segment(b,[x,y],entrance,1.6,.04,-.035,"#5f615d");
    b.box(x,-.045,-y,16,.07,13,"#6f716d");
  }
  g.anchors.buildings.forEach(([x, y], i) => {
    if (gardenLot(i)) { garden(b,x,-y,i); return; }
    const z = -y,
      w = 10 + ((i * 7) % 6),
      d = 8 + ((i * 3) % 5),
      floors = 1 + ((i * 13) % 3),
      h = 3.1 * floors + 1.2,
      c = walls[(i * 11 + Math.floor(i/5)) % walls.length];
    b.box(x, 0.18, z, w + 1.8, 0.44, d + 1.8, "#5d605c");
    b.box(x, h / 2 + 0.3, z, w, h, d, c);
    b.box(x, h + 0.35, z, w + 0.55, 0.38, d + 0.55, "#dfd7c8");
    b.box(x, h + 0.58, z, w - 0.65, 0.14, d - 0.65, ["#525552","#4b4d4c","#565957","#5d524e"][i%4]);
    for (const side of [-1, 1]) {
      b.box(x, h + 0.8, z + (side * d) / 2, w + 0.1, 0.65, 0.25, c);
      b.box(x + (side * w) / 2, h + 0.8, z, 0.25, 0.65, d, c);
      for (let f = 0; f < floors; f++)
        for (let k = -1; k <= 1; k++) {
          const wx = x + k * w * 0.3,
            wy = 2.1 + 3.1 * f,
            wz = z + side * (d / 2 + 0.03);
          b.box(wx, wy, wz, 2.0, 1.7, 0.16, "#f0e5d2");
          b.box(
            wx,
            wy,
            wz + side * 0.12,
            1.64,
            1.35,
            0.14,
            night && (i+k+f)%3 === 0 ? "#ffd391" : ["#425b64","#526d71","#657c7e"][(i+f+k+1)%3],
          );
          b.box(wx, wy, wz + side * 0.2, 0.09, 1.4, 0.08, c);
        }
      b.box(x, 3.1, z + side * (d / 2 + 0.62), w * 0.85, 0.25, 1.5, awn[i % 4]);
      for (let k = 0; k < 7; k++)
        b.box(
          x - w * 0.36 + k * w * 0.113,
          3.24,
          z + side * (d / 2 + 0.62),
          w * 0.053,
          0.08,
          1.52,
          "#f1e4ce",
        );
      b.box(x + side * (w / 2 + 0.03), h * 0.58, z, 0.1, 1.5, 2.2, "#657b7a");
    }
    if (floors < 3 && i % 4 === 1) {
      b.part("roof", x, h+1.85, z, w+1.25, 2.85, d+1.25, ["#985d47","#ad7353","#825849"][i%3]);
      return;
    }
    if (i % 4 === 2) {
      for (let n=0;n<3;n++) {
        b.box(x-w*.23+n*1.1,h+.8,z+d*.18,1,.15,2.1,"#3f5969");
        b.box(x-w*.23+n*1.1,h+.89,z+d*.18,1,.025,.05,"#90a3a7");
      }
    }
    b.box(x + w * 0.22, h + 1.22, z - d * 0.15, 2.8, 1.6, 2.3, "#d4c5b0");
    if (i % 3 === 0)
      b.part(
        "cylinder",
        x - w * 0.22,
        h + 1.1,
        z + 0.3,
        1.7,
        1.45,
        1.7,
        "#677674",
      );
  });
  g.anchors.trees.forEach(([x, y], i) => {
    shadeTree(b,x,-y,i,4.9+((i*17)%31)/10);
  });
  for (const l of g.sidewalks.filter((l) => l.junction in g.junctions)) {
    const p = along(l, 0.97, 0.55),
      [dx, dy] = l.tangent;
    b.part("cylinder", p[0], 2.8, -p[1], 0.2, 5.5, 0.2, "#697474");
    segment(b, p, [p[0] + dy * 5, p[1] - dx * 5], 0.15, 0.15, 5.45, "#9da4a1");
    // Space fixtures evenly, leaving half a spacing clear at either end.
    const count = Math.max(1, Math.round(l.length / 30));
    for (let i = 0; i < count; i++) {
      const base = along(l, (i + .5) / count, -l.width / 2 + 1);
      lamps.push(lampPlacement(base, dy, -dx));
    }
  }
  addStreetlights(group, lamps, night);
  const roadSurface = roads.make();
  roadSurface.traverse((mesh) => {
    if (!(mesh instanceof T.InstancedMesh)) return;
    finishRoad(mesh.material, night);
  });
  group.add(roadSurface, b.make());
  return group;
}

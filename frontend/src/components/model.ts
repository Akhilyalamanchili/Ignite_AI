import { approachMarkings, asphaltFinish } from "./roads";
import { garden, shadeTree } from "./landscape";
import { surroundings } from "./surroundings";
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
function polygon(
  group: T.Group,
  points: Point[],
  height: number,
  color: string,
) {
  const s = new T.Shape(points.map(([x, y]) => new T.Vector2(x, y)));
  const mesh = new T.Mesh(
    new T.ShapeGeometry(s),
    new T.MeshStandardMaterial({ color, side: T.DoubleSide }),
  );
  if (color === asphalt) asphaltFinish(mesh.material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = height;
  mesh.receiveShadow = true;
  group.add(mesh);
}
const asphalt = "#363d42",
  paint = "#f6f4e5";
export function district(g: Geometry, night: boolean) {
  const group = new T.Group(),
    b = new Batch(),
    roads = new Batch();
  surroundings(g, b, roads, night);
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
        0.1,
        0.025,
        0.025,
        "#e3cb84",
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
    segment(b, a, q, m.width, 0.31, 0.14, "#d6d7c9");
    segment(b, a, q, m.width * 0.77, 0.12, 0.33, "#8cae68");
    for (const p of [a, q])
      b.part("cylinder", p[0], 0.14, -p[1], m.width, 0.31, m.width, "#d6d7c9");
  }
  for (const [x, y] of g.anchors.refuges)
    b.part("cylinder", x, 0.09, -y, 1.5, 0.18, 1.5, "#dfcbaa");
  for (const j of Object.values(g.junctions))
    polygon(group, j.polygon, 0.003, asphalt);
  for (const a of g.walkingAreas) polygon(group, a.shape, 0.14, "#ddc7ab");
  for (const l of g.sidewalks) {
    segment(b, l.shape[0], l.stopLine, l.width, 0.22, 0.03, "#ddc2a5");
    for (let i = 1; i < l.length; i += 2.6) {
      segment(
        b,
        along(l, i / l.length, -1.3),
        along(l, i / l.length, 1.3),
        0.035,
        0.012,
        0.145,
        "#baaa93",
      );
      segment(
        b,
        along(l, i / l.length, -1.37),
        along(l, Math.min(1, (i + 1.3) / l.length), -1.37),
        0.24,
        0.25,
        0.03,
        "#d6b973",
      );
      segment(
        b,
        along(l, Math.min(1, (i + 1.3) / l.length), -1.37),
        along(l, Math.min(1, (i + 2.6) / l.length), -1.37),
        0.24,
        0.25,
        0.03,
        "#484b45",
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
    segment(b,[x,y],entrance,distance>25 ? 3.8 : 2.7,.06,-.035,"#b4aa96");
    b.box(x,-.045,-y,17,.08,14,"#bbaf99");
  }
  g.anchors.buildings.forEach(([x, y], i) => {
    if (gardenLot(i)) { garden(b,x,-y,i); return; }
    const z = -y,
      w = 10 + ((i * 7) % 6),
      d = 8 + ((i * 3) % 5),
      floors = 1 + ((i * 13) % 3),
      h = 3.1 * floors + 1.2,
      c = walls[(i * 11 + Math.floor(i/5)) % walls.length];
    b.box(x, 0.18, z, w + 2, 0.42, d + 2, "#ddd3be");
    b.box(x, h / 2 + 0.3, z, w, h, d, c);
    b.box(x, h + 0.35, z, w + 0.55, 0.4, d + 0.55, "#ede2cf");
    b.box(x, h + 0.58, z, w - 0.65, 0.14, d - 0.65, ["#968875","#897a70","#969993","#a78270"][i%4]);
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
    const lp = along(l, 0.47, 0.65);
    b.part("cylinder", lp[0], 2.8, -lp[1], 0.13, 5.6, 0.13, "#91958a");
    b.box(lp[0], 5.65, -lp[1], 1.4, 0.16, 0.55, night ? "#ffcc72" : "#f3e7c7");
  }
  const roadSurface = roads.make();
  roadSurface.traverse((mesh) => {
    if (!(mesh instanceof T.InstancedMesh)) return;
    asphaltFinish(mesh.material);
  });
  group.add(roadSurface, b.make());
  return group;
}

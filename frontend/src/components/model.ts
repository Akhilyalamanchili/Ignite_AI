// All procedural geometry is batched by primitive. Heading zero faces local -Z.
import * as T from "three";
import type { Geometry, Point, Lane } from "../types/sim";
const primitives = {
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
        new T.MeshStandardMaterial({ roughness: 0.86 }),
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
  b.box(0, -2.8, 0, 428, 2.5, 170, "#a49b86");
  b.box(0, -1.45, 0, 428, 1.3, 170, "#d5c6a9");
  b.box(0, -0.44, 0, 428, 0.8, 170, "#b9ca96");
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
      for (let i = 2; i < l.length - 3; i += 7)
        segment(
          b,
          along(l, i / l.length, -1.6),
          along(l, (i + 3.2) / l.length, -1.6),
          0.14,
          0.025,
          0.023,
          paint,
        );
      segment(
        b,
        along(l, 0, 1.52),
        along(l, 1, 1.52),
        0.11,
        0.025,
        0.024,
        "#e6cf9c",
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
      if (l.junction in g.junctions) {
        const p = along(l, 0.86),
          a = -Math.atan2(...l.tangent);
        b.box(p[0], 0.027, -p[1], 0.2, 0.025, 2.3, paint, a);
        for (const s of [-1, 1])
          b.box(
            p[0] + s * Math.cos(a) * 0.25 - Math.sin(a) * 0.69,
            0.03,
            -p[1] - s * Math.sin(a) * 0.25 - Math.cos(a) * 0.69,
            0.16,
            0.025,
            0.82,
            paint,
            a + s * 0.65,
          );
      }
    }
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
        "#e2c355",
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
  const walls = [
      "#ebd9bb",
      "#e6ccae",
      "#c9d6cf",
      "#e6d7c9",
      "#cfbba8",
      "#d9dadd",
    ],
    awn = ["#bb6947", "#4a8b80", "#c49c55", "#7c95a2"];
  g.anchors.buildings.forEach(([x, y], i) => {
    const z = -y,
      w = 10 + ((i * 7) % 6),
      d = 8 + ((i * 3) % 5),
      floors = 1 + ((i * 13) % 3),
      h = 3.1 * floors + 1.2,
      c = walls[i % walls.length];
    b.box(x, 0.18, z, w + 2, 0.42, d + 2, "#ddd3be");
    b.box(x, h / 2 + 0.3, z, w, h, d, c);
    b.box(x, h + 0.35, z, w + 0.55, 0.4, d + 0.55, "#ede2cf");
    b.box(x, h + 0.58, z, w - 0.65, 0.14, d - 0.65, "#aaa398");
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
            night && i % 3 === 0 ? "#ffd780" : "#627674",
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
    const z = -y,
      size = 4.2 + ((i * 17) % 26) / 10;
    b.part("cylinder", x, 0.23, z, 2.2, 0.45, 2.2, "#c9bd99");
    b.part("cylinder", x, 2.1, z, 0.6, 4, 0.6, "#7c5a43");
    for (let k = 0; k < 5; k++) {
      const a = k * 2.39 + i;
      b.part(
        "ball",
        x + Math.cos(a) * size * 0.21,
        3.2 + size * 0.25 + k * 0.29,
        z + Math.sin(a) * size * 0.21,
        size * 0.77,
        size * (0.66 + k * 0.022),
        size * 0.77,
        ["#669452", "#77a65e", "#84b36b", "#92bc72", "#79a75c"][k],
        a,
      );
    }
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
    mesh.material.onBeforeCompile = (
      shader: T.WebGLProgramParametersWithUniforms,
    ) => {
      shader.vertexShader =
        "varying vec2 roadPoint;\n" +
        shader.vertexShader.replace(
          "#include <project_vertex>",
          "#include <project_vertex>\nroadPoint=(instanceMatrix*vec4(transformed,1.)).xz;",
        );
      shader.fragmentShader =
        "varying vec2 roadPoint;\n" +
        shader.fragmentShader.replace(
          "#include <color_fragment>",
          "#include <color_fragment>\nfloat grain=fract(sin(dot(floor(roadPoint*14.),vec2(12.9898,78.233)))*43758.5453); diffuseColor.rgb *= 0.94+0.12*grain;",
        );
    };
  });
  group.add(roadSurface, b.make());
  return group;
}

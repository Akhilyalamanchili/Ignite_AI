import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Batch } from "./model";
import { frames } from "../store/useSimStore";
import type { Pose, Snapshot, Vehicle } from "../types/sim";
export const lengths: Record<string, number> = {
  motorcycle: 2.1,
  auto: 2.6,
  car: 4.2,
  van: 5,
  bus: 10.5,
  truck: 8.5,
  pedestrian: 0,
};
function model(type: string, n: number, night: boolean) {
  const b = new Batch(),
    len = lengths[type],
    wheel = "#343c3b",
    glass = "#476573";
  const car = ["#faf7e9", "#86aabb", "#d57450", "#72b7d6", "#819392"][n % 5];
  const w =
    (
      {
        motorcycle: 0.8,
        auto: 1.3,
        car: 1.72,
        van: 1.9,
        bus: 2.48,
        truck: 2.4,
      } as Record<string, number>
    )[type] || 0.48;
  if (type === "pedestrian" || type === "motorcycle") {
    const lift = type === "motorcycle" ? 0.48 : 0;
    if (lift) {
      b.box(
        0,
        0.47,
        0,
        0.48,
        0.35,
        1.65,
        ["#b74736", "#52595c", "#4267aa"][n % 3],
      );
      for (const z of [-0.72, 0.72])
        b.part("ball", 0, 0.29, z, 0.23, 0.57, 0.57, wheel);
    }
    b.box(0, 0.48 + lift, 0, 0.35, 0.8, 0.3, "#506273");
    b.box(
      0,
      1.03 + lift,
      0,
      0.47,
      0.62,
      0.33,
      ["#c17143", "#488180", "#a94840", "#eed68c"][n % 4],
    );
    b.part(
      "ball",
      0,
      1.54 + lift,
      -0.02,
      0.36,
      0.45,
      0.37,
      lift ? "#464b50" : "#aa7859",
    );
  } else {
    const h =
      type === "bus"
        ? 1.9
        : type === "truck"
          ? 1.65
          : type === "auto"
            ? 1.1
            : 0.92;
    b.box(0, 0.49, 0, w * 0.93, 0.31, len * 0.92, wheel);
    b.box(
      0,
      0.45 + h * 0.39,
      0,
      w,
      h * 0.78,
      len * 0.97,
      type === "auto"
        ? "#248447"
        : type === "bus"
          ? "#db823d"
          : type === "truck"
            ? "#107a76"
            : type === "van"
              ? "#eeeae0"
              : car,
    );
    if (type === "auto") {
      b.box(0, 1.35, -0.13, w * 0.87, 0.56, len * 0.73, glass);
      b.box(0, 1.73, -0.06, w * 1.03, 0.25, len * 0.87, "#f0c82b");
    } else if (type === "car") {
      b.box(0, 1.21, 0.11, w * 0.84, 0.52, len * 0.59, glass);
      b.box(0, 1.51, 0.16, w * 0.79, 0.12, len * 0.48, car);
    } else if (type === "bus") {
      b.box(0, 2.09, 0, w * 1.007, 0.74, len * 0.94, glass);
      b.box(0, 2.54, 0, w * 1.02, 0.25, len * 0.98, "#f3e1b8");
      for (let z = -4.4; z < 4.8; z += 1.17)
        b.box(0, 2.09, z, w * 1.018, 0.75, 0.09, "#efe2cb");
    } else {
      b.box(0, 1.6, -len * 0.31, w * 0.92, 0.67, len * 0.29, glass);
      b.box(
        0,
        2,
        -len * 0.31,
        w,
        0.15,
        len * 0.32,
        type === "truck" ? "#14817f" : "#eeeae0",
      );
      b.box(
        0,
        1.57,
        len * 0.17,
        w,
        1.86,
        len * 0.64,
        type === "truck" ? "#b6bfc0" : "#f2f0e8",
      );
      if (type === "truck")
        for (let z = -1; z < len * 0.47; z += 0.55)
          b.box(0, 1.6, z, w * 1.02, 1.65, 0.07, "#d1d6d2");
    }
    for (const side of [-1, 1]) {
      for (const z of [-len * 0.31, len * 0.3])
        b.part("ball", side * w * 0.46, 0.4, z, 0.28, 0.65, 0.65, wheel);
      b.box(
        side * w * 0.34,
        0.79,
        -len * 0.49,
        w * 0.22,
        0.17,
        0.08,
        night ? "#fff7af" : "#eee6cb",
      );
      b.box(side * w * 0.35, 0.78, len * 0.49, w * 0.17, 0.16, 0.08, "#c43a2c");
    }
  }
  const group = b.make(),
    parts: T.BufferGeometry[] = [];
  group.traverse((obj) => {
    if (!(obj instanceof T.InstancedMesh)) return;
    for (let i = 0; i < obj.count; i++) {
      const m = new T.Matrix4(),
        c = new T.Color();
      obj.getMatrixAt(i, m);
      obj.getColorAt(i, c);
      const geo = obj.geometry.index
        ? obj.geometry.toNonIndexed()
        : obj.geometry.clone();
      geo.applyMatrix4(m);
      geo.deleteAttribute("uv");
      const colors = new Float32Array(geo.attributes.position.count * 3);
      for (let k = 0; k < colors.length; k += 3) c.toArray(colors, k);
      geo.setAttribute("color", new T.BufferAttribute(colors, 3));
      parts.push(geo);
    }
    obj.dispose();
    (obj.material as T.Material).dispose();
  });
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}
export function Actors({
  s,
  night,
  inspect,
  selected,
}: {
  s: Snapshot;
  night: boolean;
  inspect: (id: string) => void;
  selected: string;
}) {
  const material = useMemo(
    () => new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.73 }),
    [],
  );
  const groups = useMemo(() => {
    const out = new Map<
      string,
      { mesh: T.InstancedMesh; ids: string[]; count: number }
    >();
    for (const type of Object.keys(lengths))
      for (let n = 0; n < 5; n++) {
        const mesh = new T.InstancedMesh(model(type, n, night), material, 1024);
        mesh.count = 0;
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        out.set(type + n, { mesh, ids: [], count: 0 });
      }
    return out;
  }, [night, material]);
  useEffect(
    () => () => {
      groups.forEach((g) => {
        g.mesh.geometry.dispose();
        g.mesh.dispose();
      });
    },
    [groups],
  );
  const prev = useMemo(
    () =>
      new Map<string, Pose>(
        [
          ...(frames.previous?.vehicles || []),
          ...(frames.previous?.pedestrians || []),
        ].map((v) => [v.id, v]),
      ),
    [s.tick, s.control.seed],
  );
  const ring = useRef<T.Mesh>(null),
    obj = useMemo(() => new T.Object3D(), []);
  const glow = useRef<T.InstancedMesh>(null),
    pulse = useRef<T.InstancedMesh>(null);
  useFrame(() => {
    const t = Math.min(
      1,
      ((performance.now() - frames.time) * s.control.speed) / 1000,
    );
    let lights = 0,
      born = 0;
    for (const g of groups.values()) g.count = 0;
    if (ring.current) ring.current.visible = false;
    function draw(v: Pose, type: string) {
      const old = prev.get(v.id) || v,
        delta = ((v.angle - old.angle + 540) % 360) - 180,
        a = (-(old.angle + delta * t) * Math.PI) / 180;
      const x = old.x + (v.x - old.x) * t + (Math.sin(a) * lengths[type]) / 2,
        z = -old.y - (v.y - old.y) * t + (Math.cos(a) * lengths[type]) / 2;
      const g = groups.get(type + (Number(v.id.slice(1)) % 5))!;
      if (g.count >= g.mesh.instanceMatrix.count) return;
      obj.position.set(
        x,
        type === "pedestrian"
          ? 0.16 +
              0.045 *
                Math.abs(Math.sin((s.tick + t) * 6)) *
                Math.min(1, v.speed)
          : 0.035,
        z,
      );
      obj.rotation.set(0, a, 0);
      obj.scale.setScalar(1);
      obj.updateMatrix();
      g.mesh.setMatrixAt(g.count, obj.matrix);
      g.ids[g.count++] = v.id;
      if (selected === v.id && ring.current) {
        ring.current.visible = true;
        ring.current.position.set(x, 0.09, z);
      }
      if (
        frames.stepped &&
        t < 1 &&
        (v as Vehicle).isNew &&
        pulse.current &&
        born < 256
      ) {
        obj.position.set(x, 0.095, z);
        obj.rotation.set(-Math.PI / 2, 0, 0);
        obj.scale.setScalar(1 + t);
        obj.updateMatrix();
        pulse.current.setMatrixAt(born++, obj.matrix);
      }
      if (night && glow.current && type !== "pedestrian" && lights < 2046) {
        for (const side of [-1, 1]) {
          const brake = side === 1;
          if (brake && !(v as Vehicle).isBraking && v.speed >= 0.5) continue;
          const d = side * (lengths[type] / 2 + 0.5);
          obj.position.set(x + Math.sin(a) * d, 0.07, z + Math.cos(a) * d);
          obj.rotation.set(-Math.PI / 2, 0, 0);
          obj.scale.set(1, brake ? 0.7 : 1.6, 1);
          obj.updateMatrix();
          glow.current.setMatrixAt(lights, obj.matrix);
          glow.current.setColorAt(
            lights++,
            new T.Color(brake ? "#ff3928" : "#ffe7a9"),
          );
        }
      }
    }
    for (const v of s.vehicles) draw(v, v.type);
    for (const p of s.pedestrians) draw(p, "pedestrian");
    groups.forEach((g) => {
      g.mesh.count = g.count;
      g.mesh.instanceMatrix.needsUpdate = true;
    });
    if (glow.current) {
      glow.current.count = lights;
      glow.current.instanceMatrix.needsUpdate = true;
      if (glow.current.instanceColor)
        glow.current.instanceColor.needsUpdate = true;
    }
    if (pulse.current) {
      pulse.current.count = born;
      pulse.current.instanceMatrix.needsUpdate = true;
    }
  });
  return (
    <>
      {[...groups].map(([key, g]) => (
        <primitive
          key={key}
          object={g.mesh}
          onClick={(e: { stopPropagation: () => void; instanceId: number }) => {
            if (!key.startsWith("pedestrian")) {
              e.stopPropagation();
              inspect(g.ids[e.instanceId]);
            }
          }}
        />
      ))}
      <mesh ref={ring} rotation-x={-Math.PI / 2}>
        <ringGeometry args={[2.15, 2.4, 40]} />
        <meshBasicMaterial color="#02a897" />
      </mesh>
      <instancedMesh
        ref={glow}
        args={[undefined, undefined, 2048]}
        frustumCulled={false}
      >
        <circleGeometry args={[1, 12]} />
        <meshBasicMaterial transparent opacity={0.28} depthWrite={false} />
      </instancedMesh>
      <instancedMesh
        ref={pulse}
        args={[undefined, undefined, 256]}
        frustumCulled={false}
      >
        <ringGeometry args={[2, 2.2, 32]} />
        <meshBasicMaterial color="#32d6b9" />
      </instancedMesh>
    </>
  );
}

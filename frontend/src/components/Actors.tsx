import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { Batch } from "./model";
import { frameFor } from "../store/useSimStore";
import type { Pose, Snapshot, Vehicle } from "../types/sim";
export const lengths: Record<string, number> = {
  motorcycle: 2.1,
  auto: 2.6,
  car: 4.2,
  van: 5,
  bus: 10.5,
  truck: 8.5,
  ambulance: 5.5,
  fire_engine: 8.5,
  emergency: 4.8,
  pedestrian: 0,
};
function model(type: string, n: number, night: boolean) {
  const b = new Batch(),
    len = lengths[type],
    wheel = "#1f2326",
    glass = "#1e3a52";
  const car = ["#f8f8f5", "#ef4444", "#38bdf8", "#f59e0b", "#e2e8f0"][n % 5];
  const busPaint = ["#f59e0b", "#2563eb", "#f97316", "#10b981", "#ef4444"][n%5];
  const cabPaint = ["#f97316", "#3b82f6", "#eab308", "#10b981", "#ef4444"][n%5];
  const w =
    (
      {
        motorcycle: 0.8,
        auto: 1.3,
        car: 1.72,
        van: 1.9,
        bus: 2.48,
        truck: 2.4,
        ambulance: 2,
        fire_engine: 2.5,
        emergency: 1.9,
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
        ["#ef4444", "#3b82f6", "#f59e0b"][n % 3],
      );
      for (const z of [-0.72, 0.72])
        {
          b.part("tire", 0, .3, z, .16, .59, .59, wheel);
          b.part("tire", 0, .3, z, .17, .34, .34, "#9eaaaa");
        }
      b.box(0,.87,-.48,.7,.07,.1,"#47504e");
      b.part("ball",0,.74,-.69,.28,.29,.18,"#f2e8c7");
      b.part("body",0,.69,-.24,.48,.35,.74,car);
      b.box(0,.76,.38,.45,.13,.6,"#292f32");
    }
    if (lift) {
      for(const side of [-1,1]) {
        b.part("ball",side*.18,.71,.09,.17,.38,.52,"#435668");
        b.box(side*.2,.43,-.1,.16,.4,.18,"#3f505d");
        b.box(side*.2,.25,-.17,.18,.12,.28,"#34393b");
        b.part("ball",side*.22,1.05,-.22,.17,.21,.52,"#9c755a");
        b.box(side*.18,.47,-.68,.055,.36,.07,"#8e9796");
      }
      b.part("ball",0,1.15,-.03,.43,.59,.36,["#f8fafc","#fb923c","#38bdf8"][n%3]);
      b.part("ball",0,1.57,-.09,.35,.39,.37,["#f1f5f9","#facc15","#e2e8f0"][n%3]);
      b.part("ball",0,1.59,-.22,.31,.14,.14,glass);
      b.box(0,.72,.79,.18,.09,.09,"#ff3b30");
    } else {
    b.box(0, 0.48 + lift, 0, 0.35, 0.8, 0.3, "#475569");
    b.box(
      0,
      1.03 + lift,
      0,
      0.47,
      0.62,
      0.33,
      ["#fb7185", "#38bdf8", "#facc15", "#f8fafc"][n % 4],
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
    }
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
    b.part(
      type === "car" || type === "auto" ? "body" : "box",
      0,
      0.45 + h * 0.39,
      0,
      w,
      h * 0.78,
      len * 0.97,
      type === "auto"
        ? "#16a34a"
        : type === "bus"
          ? busPaint
          : type === "truck"
            ? cabPaint
            : type === "van"
              ? "#f8fafc"
              : car,
    );
    if (type === "auto") {
      b.box(0,1.34,-.67,w*.87,.58,.08,glass);
      b.box(0,1.02,.39,w*.84,.32,.28,"#483d32");
      for(const side of [-1,1]) b.box(side*w*.43,1.35,.56,.08,.7,.1,"#333e37");
      b.part("body",0,1.72,-.03,w*1.03,.29,len*.88,"#facc15");
      b.part("body",0,.84,-.94,w*.61,.6,.67,"#16a34a");
      b.part("ball",0,.93,-1.19,.27,.23,.08,"#fff9d6");
      b.box(0,1.36,.89,w*.88,.55,.08,"#353e39");
    } else if (type === "car") {
      const hatch = n === 1 || n === 3;
      const cabinLength = len * (hatch ? .71 : .59);
      const cabinCenter = hatch ? .29 : .06;
      b.part("cabin",0,hatch ? 1.27 : 1.22,cabinCenter,w*.95,hatch ? .81 : .70,cabinLength,glass);
      b.part("body",0,hatch ? 1.65 : 1.55,cabinCenter,w*.76,.11,cabinLength*.47,car);
      if(hatch) b.part("body",0,1.22,1.29,w*.84,.11,.43,car);
      b.part("body",0,1.02,-1.34,w*.90,.11,.96,car);
      b.box(0,.66,-2.03,.81,.16,.09,"#263136");
      b.box(0,.68,-2.079,.69,.028,.014,"#adb5b5");
      b.box(0,.55,-2.068,.38,.11,.05,"#dfdfd4");
      for(const side of [-1,1]) {
        b.box(side*w*.423,1.26,.16,.08,.51,.1,"#293238");
        b.box(side*w*.51,1.15,-.68,.23,.16,.27,car);
        b.box(side*w*.499,.99,.52,.045,.055,.22,"#d4d9d8");
      }
    } else if (type === "bus") {
      b.box(0, 2.09, 0, w * 1.007, 0.74, len * 0.94, glass);
      b.box(0,1.97,-len*.482,w*.86,.85,.08,glass);
      b.box(0,2.40,-len*.487,w*.62,.18,.09,"#303935");
      for (const z of [-3.65,2.75]) {
        b.box(-w*.507,1.25,z,.08,2.05,.91,"#2c393b");
        for(const pane of [-1,1]) b.box(-w*.528,1.63,z+.21*pane,.035,.96,.34,glass);
      }
      b.box(0, 2.54, 0, w * 1.02, 0.25, len * 0.98, "#fafaf8");
      for (let z = -4.4; z < 4.8; z += 1.17)
        b.box(0, 2.09, z, w * 1.018, 0.75, 0.09, "#f5f5f0");
    } else {
      b.box(0, 1.6, -len * 0.31, w * 0.92, 0.67, len * 0.29, glass);
      b.box(
        0,
        2,
        -len * 0.31,
        w,
        0.15,
        len * 0.32,
        type === "truck" ? cabPaint : "#f8fafc",
      );
      b.box(
        0,
        1.57,
        len * 0.17,
        w,
        1.86,
        len * 0.64,
        type === "truck" ? "#e5e7eb" : "#f8fafc",
      );
      b.box(0,1.52,-len*.475,w*.84,.59,.09,glass);
      b.box(0,1.64,len*.492,.035,1.55,.07,"#727976");
      for (const side of [-1,1]) {
        b.box(side*w*.33,1.27,len*.495,.055,.62,.06,"#747e7c");
        b.box(side*w*.53,1.52,-len*.36,.14,.24,.22,"#3c4646");
      }
      if(type === "van") {
        b.box(w*.503,1.56,.55,.04,1.23,.035,"#9fa9a6");
        b.box(w*.506,1.25,.76,.05,.06,.24,"#495356");
      }
      if (type === "truck")
        for (let z = -1; z < len * 0.47; z += 0.55)
          b.box(0, 1.6, z, w * 1.02, 1.65, 0.07, "#d1d6d2");
    }
    if (["ambulance", "fire_engine", "emergency"].includes(type)) {
      const paint=type==="fire_engine" ? "#c9242e" : "#f5f4ed";
      b.box(0,1.57,len*.17,w,1.86,len*.64,paint);
      for (const side of [-1,1]) {
        b.box(side*w*.505,1.38,len*.17,.04,.32,len*.58,type==="fire_engine"?"#f8d24b":"#d52b38");
        if (type==="ambulance") {
          b.box(side*w*.532,1.86,len*.12,.04,.50,.14,"#d52b38");
          b.box(side*w*.532,1.86,len*.12,.04,.14,.50,"#d52b38");
        }
      }
      b.box(-w*.22,2.59,-len*.21,w*.35,.16,.27,"#ef3333");
      b.box(w*.22,2.59,-len*.21,w*.35,.16,.27,"#2479eb");
    }
    b.box(0,.64,-len*.49,w*.42,.18,.07,"#263134");
    b.box(0,.57,len*.49,w*.28,.13,.09,type === "car" ? "#e4e6df" : "#d7af4f");
    if(type === "bus") {
      b.box(0,2.68,-.25,w*.66,.21,2.2,"#bbb9ac");
      b.box(0,1.51,0,w*1.014,.12,len*.96,"#f2d7ad");
    }
    for (const side of [-1, 1]) {
      for (const z of [-len * 0.31, len * 0.3]) {
        if (type === "auto" && z < 0 && side === 1) continue;
        const x = type === "auto" && z < 0 ? 0 : side*w*.47;
        const diameter = type === "bus" || type === "truck" ? .95 : .66;
        b.part("tire",x,diameter/2,z,.25,diameter,diameter,wheel);
        b.part("tire",x,diameter/2,z,.263,diameter*.58,diameter*.58,"#a9b4b6");
        b.part("tire",x,diameter/2,z,.275,diameter*.26,diameter*.26,"#586467");
      }
      b.box(
        side * w * 0.34,
        0.79,
        -len * 0.49,
        w * 0.22,
        0.17,
        0.08,
        night ? "#fff9b0" : "#fff9e6",
      );
      b.box(side * w * 0.35, 0.78, len * 0.49, w * 0.17, 0.16, 0.08, "#ff3b30");
    }
  }
  const glazing = new T.Color(glass);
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
      const gloss = new Float32Array(geo.attributes.position.count);
      if (c.equals(glazing)) gloss.fill(1);
      geo.setAttribute("glazing",new T.BufferAttribute(gloss,1));
      parts.push(geo);
    }
    obj.dispose();
    (obj.material as T.Material).dispose();
  });
  const merged = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  return merged;
}

type RenderPose = { x: number; z: number; yaw: number };
type ActorMotion = { from: RenderPose; sample: RenderPose; displayed: RenderPose };

export function Actors({
  s,
  night,
  inspect,
  selected, worldName,
}: {
  s: Snapshot;
  night: boolean;
  inspect: (id: string) => void;
  selected: string; worldName?:"fixed"|"dynamic";
}) {
  const frames=frameFor(worldName);
  const material = useMemo(
    () => {
      const finish = new T.MeshStandardMaterial({vertexColors:true,roughness:.36,metalness:.22});
      finish.onBeforeCompile = shader => {
        shader.vertexShader = "attribute float glazing; varying float windowPane;\n"+shader.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nwindowPane=glazing;");
        shader.fragmentShader = "varying float windowPane;\n"+shader.fragmentShader
          .replace("#include <roughnessmap_fragment>","#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.19,windowPane);")
          .replace("#include <opaque_fragment>",`float grazing=pow(1.-abs(dot(normal,normalize(vViewPosition))),2.);
            outgoingLight+=windowPane*(.05+.24*grazing)*vec3(.48,.67,.8)*${night ? ".12" : "1."};
            #include <opaque_fragment>`);
      };
      return finish;
    },
    [night],
  );
  useEffect(() => () => material.dispose(), [material]);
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
  const rendered = useRef(new Map<string, ActorMotion>());
  const lastFrames = useRef(frames);
  const lastTransition = useRef(frames.transition);
  const ring = useRef<T.Mesh>(null),
    obj = useMemo(() => new T.Object3D(), []);
  const glow = useRef<T.InstancedMesh>(null),
    pulse = useRef<T.InstancedMesh>(null);
  useFrame((_, delta) => {
    const snapshot = frames.current ?? s;
    const { transition } = frames;
    let previousPoses: Map<string, ActorMotion> | undefined;
    const sameWorld = frames === lastFrames.current;
    if (!sameWorld || transition !== lastTransition.current) {
      // Carry both the interpolation point and the visible pose across ticks.
      if (sameWorld && transition && !transition.reset) previousPoses = rendered.current;
      rendered.current = new Map();
      lastFrames.current = frames;
      lastTransition.current = transition;
    }
    const t = transition
      ? T.MathUtils.clamp((performance.now() - frames.time) / transition.durationMs, 0, 1)
      : 1;
    // Smooth small changes in velocity when snapshots arrive at uneven intervals.
    const responseMs = T.MathUtils.clamp((transition?.durationMs ?? 1000) * 0.07, 25, 80);
    const blend = -Math.expm1((-delta * 1000) / responseMs);
    let lights = 0,
      born = 0;
    for (const g of groups.values()) g.count = 0;
    if (ring.current) ring.current.visible = false;
    function draw(v: Pose, type: string) {
      const g = groups.get(type + (Number(v.id.slice(1)) % 5))!;
      if (g.count >= g.mesh.instanceMatrix.count) return;
      const targetYaw = -T.MathUtils.degToRad(v.angle);
      const halfLength = lengths[type] / 2;
      const targetX = v.x + Math.sin(targetYaw) * halfLength;
      const targetZ = -v.y + Math.cos(targetYaw) * halfLength;
      let motion = rendered.current.get(v.id);
      if (!motion) {
        const previous = previousPoses?.get(v.id);
        const from = previous?.sample ?? { x: targetX, z: targetZ, yaw: targetYaw };
        motion = { from, sample: { ...from }, displayed: previous?.displayed ?? { ...from } };
        rendered.current.set(v.id, motion);
      }
      const { from, sample, displayed } = motion;
      const turn = T.MathUtils.euclideanModulo(targetYaw - from.yaw + Math.PI, 2 * Math.PI) - Math.PI;
      sample.x = T.MathUtils.lerp(from.x, targetX, t);
      sample.z = T.MathUtils.lerp(from.z, targetZ, t);
      sample.yaw = from.yaw + turn * t;
      displayed.x = T.MathUtils.lerp(displayed.x, sample.x, blend);
      displayed.z = T.MathUtils.lerp(displayed.z, sample.z, blend);
      displayed.yaw = T.MathUtils.lerp(displayed.yaw, sample.yaw, blend);
      const { x, z, yaw } = displayed;
      obj.position.set(
        x,
        type === "pedestrian"
          ? 0.16 +
              0.045 *
                Math.abs(Math.sin((snapshot.tick + t) * 6)) *
                Math.min(1, v.speed)
          : 0.035,
        z,
      );
      obj.rotation.set(0, yaw, 0);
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
          obj.position.set(x + Math.sin(yaw) * d, 0.07, z + Math.cos(yaw) * d);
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
    for (const v of snapshot.vehicles) draw(v, v.type);
    for (const p of snapshot.pedestrians) draw(p, "pedestrian");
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

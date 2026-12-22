import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei/core/OrbitControls.js";
import { Html } from "@react-three/drei/web/Html.js";
import * as T from "three";
import type { OrbitControls as Orbit } from "three-stdlib";
import type { Geometry, Snapshot, Lane, Point } from "../types/sim";
import { district, along, Batch } from "./model";
import { Actors } from "./Actors";

export type ViewProps = {
  geo: Geometry;
  s?: Snapshot;
  night: boolean;
  focus: string;
  mode: string;
  selected: string;
  inspect: (id: string) => void;
  laneClick: (id: string) => void;
  zoom: number;
};
export const names: Record<string, string> = {
  J1: "West junction",
  J2: "Central hub",
  J3: "East junction",
};
function Camera({ focus, zoom }: { focus: string; zoom: number }) {
  const controls = useRef<Orbit>(null),
    dest = useRef(new T.Vector3()),
    eye = useRef(new T.Vector3()),
    moving = useRef(true);
  const { camera, size } = useThree(),
    cam = camera as T.OrthographicCamera;
  const targetZoom = useRef(1);
  useEffect(() => {
    const x = focus === "J1" ? -130 : focus === "J3" ? 130 : 0,
      overview = ["Overview", "Top-down"].includes(focus);
    dest.current.set(x, 0, 0);
    eye.current.set(
      x + (focus === "Top-down" ? 0 : 64),
      focus === "Top-down" ? 310 : 188,
      focus === "Top-down" ? 1 : 245,
    );
    targetZoom.current =
      Math.min(
        size.width / (overview ? 445 : 145),
        size.height / (overview ? 174 : 104),
      ) * zoom;
    moving.current = true;
  }, [focus, size.width, size.height, zoom]);
  useFrame((_, dt) => {
    if (!controls.current || !moving.current) return;
    const t = 1 - Math.exp(-dt * 8);
    controls.current.target.lerp(dest.current, t);
    cam.position.lerp(eye.current, t);
    cam.zoom = T.MathUtils.lerp(cam.zoom, targetZoom.current, t);
    cam.updateProjectionMatrix();
    controls.current.update();
    if (
      cam.position.distanceTo(eye.current) < 0.02 &&
      Math.abs(cam.zoom - targetZoom.current) < 0.005
    )
      moving.current = false;
  });
  return (
    <OrbitControls
      ref={controls}
      makeDefault
      enableDamping
      maxPolarAngle={Math.PI * 0.435}
      minZoom={0.5}
      maxZoom={22}
      onStart={() => {
        moving.current = false;
      }}
    />
  );
}
function RoadPick({
  l,
  hover,
  setHover,
  click,
}: {
  l: Lane;
  hover: boolean;
  setHover: (v: string) => void;
  click: (id: string) => void;
}) {
  const [x, y] = along(l, 0.5);
  return (
    <mesh
      position={[x, 0.055, -y]}
      rotation={[-Math.PI / 2, 0, -Math.atan2(...l.tangent)]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHover(l.id);
      }}
      onPointerOut={() => setHover("")}
      onClick={(e) => {
        e.stopPropagation();
        click(l.id);
      }}
    >
      <planeGeometry args={[l.width, l.length]} />
      <meshBasicMaterial
        transparent
        opacity={hover ? 0.32 : 0}
        color="#54cfc0"
        depthWrite={false}
      />
    </mesh>
  );
}
function Fixtures({
  geo,
  s,
  night,
}: {
  geo: Geometry;
  s?: Snapshot;
  night: boolean;
}) {
  const fixtures = useMemo(() => {
    const b = new Batch();
    for (const j of Object.values(geo.junctions)) {
      for (const l of geo.lanes.filter(
        (l) => l.junction === j.id && l.index === 1,
      )) {
        const p = along(l, 0.97, -1.2),
          a = -Math.atan2(...l.tangent);
        const index = Object.entries(j.links).find(
          ([, c]) => c.fromLane === l.id,
        )?.[0];
        const raw =
          s?.signals[j.id]?.stateStr[Number(index)]?.toLowerCase() || "r";
        b.box(p[0], 4.95, -p[1], 0.75, 2, 0.55, "#263535", a);
        for (const [i, c] of ["r", "y", "g"].entries()) {
          b.part(
            "ball",
            p[0] + Math.sin(a) * 0.33,
            5.57 - i * 0.58,
            -p[1] + Math.cos(a) * 0.33,
            0.43,
            0.43,
            0.4,
            raw === c ? ["#ff5647", "#ffc63c", "#5de880"][i] : "#43504b",
          );
        }
        if (night)
          b.part(
            "cylinder",
            p[0],
            0.045,
            -p[1],
            1.8,
            0.025,
            1.8,
            raw === "g" ? "#548d68" : raw === "y" ? "#a78b54" : "#96564f",
          );
        const end = along(l, 0.97, 2.3);
        b.box(
          end[0],
          2.4,
          -end[1],
          0.5,
          0.8,
          0.4,
          s?.signals[j.id]?.pedWalkActive ? "#368bff" : "#b6433d",
          a,
        );
      }
    }
    return b.make();
  }, [geo, s?.signals, night]);
  useEffect(
    () => () => {
      fixtures.traverse((o) => {
        if (o instanceof T.InstancedMesh) {
          o.dispose();
          o.material.dispose();
        }
      });
    },
    [fixtures],
  );
  return <primitive object={fixtures} />;
}
function Barricade({ x, y, angle }: { x: number; y: number; angle: number }) {
  const ref = useRef<T.Group>(null),
    t = useRef(0);
  useFrame((_, dt) => {
    t.current += dt;
    if (ref.current) ref.current.position.y = Math.max(0, 0.95 - t.current * 3);
  });
  return (
    <group position={[x, 0, -y]} rotation-y={(-angle * Math.PI) / 180}>
      <group ref={ref}>
        {[-1, 1].map((k) => (
          <group key={k} position={[k, 0, 0]}>
            <mesh position-y={0.52}>
              <coneGeometry args={[0.35, 1, 8]} />
              <meshStandardMaterial color="#f97316" />
            </mesh>
            <mesh position-y={0.47}>
              <cylinderGeometry args={[0.17, 0.22, 0.18, 8]} />
              <meshStandardMaterial color="white" />
            </mesh>
          </group>
        ))}
        <mesh position-y={0.8}>
          <boxGeometry args={[2.7, 0.45, 0.25]} />
          <meshStandardMaterial color="#f97316" />
        </mesh>
        {[-0.8, 0, 0.8].map((x) => (
          <mesh key={x} position={[x, 0.8, 0.14]} rotation-z={-0.55}>
            <planeGeometry args={[0.23, 0.47]} />
            <meshBasicMaterial color="white" side={T.DoubleSide} />
          </mesh>
        ))}
        <mesh position-y={0.08} rotation-x={-Math.PI / 2}>
          <ringGeometry args={[1.6, 1.76, 32]} />
          <meshBasicMaterial color="#ffa035" transparent opacity={0.55} />
        </mesh>
      </group>
    </group>
  );
}
function World(p: ViewProps & { portal: React.RefObject<HTMLDivElement> }) {
  const { geo, s, night } = p,
    [hover, setHover] = useState("");
  const city = useMemo(() => district(geo, night), [geo, night]);
  useEffect(
    () => () => {
      city.traverse((o) => {
        if (o instanceof T.Mesh) {
          if (o instanceof T.InstancedMesh) o.dispose();
          else o.geometry.dispose();
          o.material.dispose();
        }
      });
    },
    [city],
  );
  const lane = geo.lanes.find((l) => l.id === hover),
    metric = s?.lanes[hover];
  return (
    <>
      <color attach="background" args={[night ? "#182a39" : "#e9ede5"]} />
      <ambientLight
        intensity={night ? 0.56 : 1.05}
        color={night ? "#abbfed" : "#fff8e8"}
      />
      <hemisphereLight
        args={[
          night ? "#a9caff" : "#fff9e7",
          night ? "#394858" : "#c1c8b4",
          night ? 0.95 : 1.5,
        ]}
      />
      <directionalLight
        position={[-120, 210, -85]}
        intensity={night ? 0.55 : 2.55}
        color={night ? "#c4d7ff" : "#fff3d9"}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-235}
        shadow-camera-right={235}
        shadow-camera-top={155}
        shadow-camera-bottom={-155}
        shadow-camera-far={550}
        shadow-normalBias={0.06}
      />
      <mesh position-y={-4.1} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[2000, 2000]} />
        <meshStandardMaterial color={night ? "#1d3140" : "#e7ebe1"} />
      </mesh>
      <primitive object={city} />
      <Fixtures geo={geo} s={s} night={night} />
      {geo.lanes.map((l) => (
        <RoadPick
          key={l.id}
          l={l}
          hover={hover === l.id}
          setHover={setHover}
          click={p.laneClick}
        />
      ))}
      {lane && metric && (
        <Html portal={p.portal}
          position={[along(lane, 0.6)[0], 2, -along(lane, 0.6)[1]]}
          center
          style={{ pointerEvents: "none" }}
        >
          <div className="laneTip">
            {lane.id} · {metric.rawQueue} queued ({metric.pcuQueue} PCU) ·{" "}
            {metric.occupancy}% occupied
            {p.mode === "Block" ? " · Click to block" : ""}
          </div>
        </Html>
      )}
      {Object.values(geo.junctions).map((j) => {
        const sig = s?.signals[j.id];
        return (
          <Html portal={p.portal}
            key={j.id}
            position={[j.center[0], 9, -j.center[1]]}
            center
            zIndexRange={[6, 1]}
            style={{ pointerEvents: "none" }}
          >
            <div className="maptag">
              <strong>{j.id}</strong>
              {names[j.id]}{" "}
              {sig && (
                <i className={"ring " + sig.phase.split(" ")[0]}>
                  {sig.remaining}
                </i>
              )}
            </div>
          </Html>
        );
      })}
      {s &&
        Object.entries(s.approaches)
          .filter(([, m]) => m.rawQueue >= 3)
          .map(([edge, m]) => {
            const l = geo.lanes.find((l) => l.edgeId === edge)!;
            const [x, y] = along(l, 0.65);
            return (
              <Html portal={p.portal}
                key={edge}
                position={[x, 2, -y]}
                center
                zIndexRange={[2, 0]}
                style={{ pointerEvents: "none" }}
              >
                <span className="qtag">{m.rawQueue} queued</span>
              </Html>
            );
          })}
      {s && (
        <Actors
          s={s}
          night={night}
          selected={p.selected}
          inspect={(id) => {
            if (p.mode === "Block") {
              const v = s.vehicles.find((v) => v.id === id);
              if (v && s.lanes[v.laneId]) p.laneClick(v.laneId);
            } else p.inspect(id);
          }}
        />
      )}
      {Object.entries(s?.blocks || {}).map(([id, v]) => (
        <Barricade key={id} {...v} />
      ))}
      <Camera focus={p.focus} zoom={p.zoom} />
    </>
  );
}
export function Diorama(p: ViewProps) {
  const portal = useRef<HTMLDivElement>(null!);
  return (<>
    <div ref={portal} style={{position:"absolute",inset:0,pointerEvents:"none",zIndex:3}} />
    <Canvas
      shadows
      orthographic
      camera={{ position: [64, 188, 245], zoom: 2.8, near: 0.1, far: 1600 }}
      dpr={[1, 1.7]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <World {...p} portal={portal} />
    </Canvas></>
  );
}

import { groundMaterial } from "./surroundings";
import { PerspectiveCamera } from "@react-three/drei/core/PerspectiveCamera.js";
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
  worldName?:"fixed"|"dynamic";
  s?: Snapshot;
  night: boolean;
  focus: string;
  mode: string;
  selected: string;
  inspect: (id: string,world?:"fixed"|"dynamic") => void;
  laneClick: (id: string,world?:"fixed"|"dynamic") => void;
  zoom: number;
};
export const names: Record<string, string> = {
  J1: "West junction",
  J2: "Central hub",
  J3: "East junction",
};
function Camera({ focus, zoom, surface }: { focus: string; zoom: number; surface?:HTMLElement }) {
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
      domElement={surface}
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
function DriverCamera({ s, selected }: { s?: Snapshot; selected: string }) {
  const camera = useRef<T.PerspectiveCamera>(null);
  const followed = useRef("");
  useFrame(() => {
    if (!camera.current) return;
    const vehicles = s?.vehicles || [];
    const v = vehicles.find(v => v.id === selected) || vehicles.find(v => v.id === followed.current) || vehicles[0];
    if (v) followed.current = v.id;
    const angle = (v?.angle ?? 90) * Math.PI / 180;
    const dx = Math.sin(angle), dz = -Math.cos(angle);
    const x = (v?.x ?? -55) + dx * 0.4, z = -(v?.y ?? 5.45) + dz * 0.4;
    const height = v?.type === "bus" || v?.type === "truck" ? 2.5 : 1.55;
    camera.current.position.set(x,height,z);
    camera.current.lookAt(x + dx * 30,height,z + dz * 30);
  });
  return <PerspectiveCamera makeDefault ref={camera} fov={72} near={0.15} far={800}/>;
}
function RoadPick({
  l,
  hover,
  blocking,
  blocked,
  setHover,
  click,
}: {
  l: Lane;
  hover: boolean;
  blocking: boolean;
  blocked: boolean;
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
        opacity={blocking ? (hover ? 0.48 : 0.12) : (hover ? 0.32 : 0)}
        color={blocking ? (blocked ? "#ef4444" : "#f59e0b") : "#54cfc0"}
        toneMapped={false}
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
  const signalData = useMemo(() => {
    const heads: {
      id: string;
      x: number;
      z: number;
      a: number;
      raw: string;
      pedX: number;
      pedZ: number;
      pedWalk: boolean;
    }[] = [];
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
        const end = along(l, 0.97, 2.3);
        heads.push({
          id: `${j.id}-${l.id}`,
          x: p[0],
          z: -p[1],
          a,
          raw,
          pedX: end[0],
          pedZ: -end[1],
          pedWalk: Boolean(s?.signals[j.id]?.pedWalkActive),
        });
      }
    }
    return heads;
  }, [geo, s?.signals]);

  const fixtures = useMemo(() => {
    const b = new Batch();
    for (const h of signalData) {
      const fx = Math.sin(h.a),
        fz = Math.cos(h.a);
      // Mounting hanger bracket connecting cleanly to the cantilever arm at y=5.45
      b.box(h.x, 5.42, h.z, 0.16, 0.9, 0.16, "#4d545c", h.a);
      // Slim safety yellow backplate trim + matte charcoal aluminum signal head
      b.box(h.x - fx * 0.04, 4.92, h.z - fz * 0.04, 0.88, 2.02, 0.10, "#eab308", h.a);
      b.box(h.x, 4.92, h.z, 0.76, 1.90, 0.44, "#1a1d21", h.a);
      // Top visor hoods over each of the 3 LED lamps
      for (let i = 0; i < 3; i++) {
        const ly = 5.48 - i * 0.56;
        b.box(h.x + fx * 0.30, ly + 0.17, h.z + fz * 0.30, 0.48, 0.07, 0.28, "#14171a", h.a);
        b.box(h.x + fx * 0.24 - fz * 0.22, ly, h.z + fz * 0.24 + fx * 0.22, 0.05, 0.34, 0.22, "#14171a", h.a);
        b.box(h.x + fx * 0.24 + fz * 0.22, ly, h.z + fz * 0.24 - fx * 0.22, 0.05, 0.34, 0.22, "#14171a", h.a);
      }
      // Subtle colored road pool under the signal at night
      if (night)
        b.part(
          "cylinder",
          h.x,
          0.04,
          h.z,
          2.2,
          0.02,
          2.2,
          h.raw === "g" ? "#1e6e3e" : h.raw === "y" ? "#7a5b14" : "#782824",
        );
      // Pedestrian signal post + matte charcoal housing
      b.part("cylinder", h.pedX, 1.25, h.pedZ, 0.12, 2.5, 0.12, "#4a5159");
      b.box(h.pedX, 2.55, h.pedZ, 0.48, 0.76, 0.34, "#1a1d21", h.a);
    }
    return b.make();
  }, [signalData, night]);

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

  const litColors = ["#ff2e22", "#ffb800", "#1ee869"];
  const offColors = ["#331918", "#332a15", "#133320"];

  return (
    <group>
      <primitive object={fixtures} />
      {signalData.map((h) => {
        const fx = Math.sin(h.a),
          fz = Math.cos(h.a);
        return (
          <group key={h.id}>
            {(["r", "y", "g"] as const).map((c, i) => {
              const on = h.raw === c;
              const ly = 5.48 - i * 0.56;
              return (
                <group
                  key={c}
                  position={[h.x + fx * 0.25, ly, h.z + fz * 0.25]}
                >
                  <mesh>
                    <sphereGeometry args={[0.19, 14, 14]} />
                    <meshBasicMaterial
                      color={on ? litColors[i] : offColors[i]}
                      toneMapped={!on}
                    />
                  </mesh>
                  {on && (
                    <mesh position={[fx * 0.04, 0, fz * 0.04]}>
                      <sphereGeometry args={[0.31, 12, 12]} />
                      <meshBasicMaterial
                        color={litColors[i]}
                        transparent
                        opacity={night ? 0.34 : 0.22}
                        depthWrite={false}
                        toneMapped={false}
                      />
                    </mesh>
                  )}
                </group>
              );
            })}
            {/* Pedestrian signal emissive lens */}
            <mesh
              position={[
                h.pedX + fx * 0.19,
                2.55,
                h.pedZ + fz * 0.19,
              ]}
            >
              <sphereGeometry args={[0.15, 12, 12]} />
              <meshBasicMaterial
                color={h.pedWalk ? "#38bdf8" : "#ff3b30"}
                toneMapped={false}
              />
            </mesh>
          </group>
        );
      })}
    </group>
  );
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
export function World(p: ViewProps & { portal: React.RefObject<HTMLDivElement>; passiveCamera?:boolean; surface?:HTMLElement; sharedHover?:string; onHover?:(id:string)=>void }) {
  const { geo, s, night } = p,
    [localHover, setLocalHover] = useState("");
  const blocking = p.mode === "Block";
  const hover = p.sharedHover ?? localHover;
  const [overActor, setOverActor] = useState(false);
  const canvas = useThree((state) => state.gl.domElement);
  const pickableLanes = useMemo(
    () => blocking ? geo.lanes.filter((l) => l.junction in geo.junctions) : geo.lanes,
    [geo, blocking],
  );
  function setHover(id: string) {
    setLocalHover(id);
    p.onHover?.(id);
  }
  // Only the pane under the pointer owns the cursor in split view.
  const pointing = (!blocking && overActor) || pickableLanes.some((l) => l.id === localHover);
  useEffect(() => {
    if (!pointing) return;
    const bodyCursor = document.body.style.cursor;
    const canvasCursor = canvas.style.cursor;
    document.body.style.cursor = canvas.style.cursor = "pointer";
    return () => {
      document.body.style.cursor = bodyCursor;
      canvas.style.cursor = canvasCursor;
    };
  }, [pointing, canvas]);
  const ground = useMemo(() => groundMaterial(night), [night]);
  useEffect(() => () => ground.dispose(), [ground]);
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
  const lane = pickableLanes.find((l) => l.id === hover),
    metric = s?.lanes[hover];
  return (
    <>
      <color attach="background" args={[night ? "#131922" : "#bed2df"]} />
      <fog attach="fog" args={[night ? "#131922" : "#bed2df", 380, 960]} />
      <ambientLight
        intensity={night ? 0.34 : 0.30}
        color={night ? "#8fa8d6" : "#fff6e5"}
      />
      <hemisphereLight
        args={[
          night ? "#7fa6db" : "#d9ebff",
          night ? "#232d38" : "#44523c",
          night ? 0.54 : 0.56,
        ]}
      />
      <directionalLight
        position={[-165, 138, 115]}
        intensity={night ? 0.92 : 2.8}
        color={night ? "#b9d0fa" : "#fff2d9"}
        castShadow
        shadow-mapSize={[4096, 4096]}
        shadow-camera-left={-320}
        shadow-camera-right={320}
        shadow-camera-top={230}
        shadow-camera-bottom={-230}
        shadow-camera-near={10}
        shadow-camera-far={760}
        shadow-bias={-0.0003}
        shadow-normalBias={0.045}
      />
      <mesh material={ground} position-y={-0.095} rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[3800, 3800]} />

      </mesh>
      <primitive object={city} />
      <Fixtures geo={geo} s={s} night={night} />
      {pickableLanes.map((l) => (
        <RoadPick
          key={l.id}
          l={l}
          hover={hover === l.id}
          blocking={blocking}
          blocked={Boolean(s?.blocks[l.id])}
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
            {blocking && (s?.blocks[lane.id] ? " · Click to unblock" : " · Click to block")}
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
                <i className={"ring " + ({GREEN:"Green",AMBER:"Amber",PED_WALK:"Walk"}[sig.phase] || "All")}>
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
        <group
          onPointerOver={(e) => {
            if (!blocking && e.object instanceof T.InstancedMesh && e.object.castShadow) {
              setOverActor(true);
            }
          }}
          onPointerOut={() => setOverActor(false)}
        >
          <Actors
            s={s} worldName={p.worldName}
            night={night}
            selected={p.selected}
            inspect={(id) => {
              if (!blocking) return p.inspect(id);
              const vehicle = s.vehicles.find((v) => v.id === id);
              if (vehicle && pickableLanes.some((l) => l.id === vehicle.laneId)) {
                p.laneClick(vehicle.laneId);
              }
            }}
          />
        </group>
      )}
      {Object.entries(s?.blocks || {}).map(([id, v]) => (
        <Barricade key={id} {...v} />
      ))}
      {p.passiveCamera ? null : p.focus === "Driver" ? <DriverCamera s={s} selected={p.selected} /> : <Camera focus={p.focus} zoom={p.zoom} surface={p.surface} />}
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

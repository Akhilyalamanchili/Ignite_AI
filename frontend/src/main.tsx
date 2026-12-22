import { Compare } from "./components/Compare";
import { MentorDemo } from "./components/MentorDemo";
import { Component, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity,
  ArrowUpRight,
  Box,
  CarFront,
  ChartNoAxesColumnIncreasing,
  ChevronDown,
  Clock3,
  Compass,
  Construction,
  Focus,
  Footprints,
  Layers3,
  Map,
  Minus,
  MousePointer2,
  Moon,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Scan,
  Settings2,
  SkipForward,
  Sun,
  Timer,
  TrafficCone,
  TrafficConeIcon,
  UsersRound,
  X,
  Route,
  Radio,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { Diorama } from "./components/Diorama";
import { Schematic } from "./components/Schematic";
import { Drawer } from "./components/Drawer";
import { useSim, connect, command } from "./store/useSimStore";
import "./style.css";
class GraphicsBoundary extends Component<
  { children: ReactNode; fallback: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
const presets = ["Off-Peak", "Normal", "Evening Rush", "Surge Hub"];
const cameras = ["Overview", "J1", "J2", "J3", "Top-down"];
const clock = (n: number) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
function App() {
  const { geo, dual, live, error, connectionError } = useSim(),
    [viewMode, setViewMode] = useState("Split Compare"),
    [night, setNight] = useState(false),
    [flat, setFlat] = useState(false),
    [drawer, setDrawer] = useState(false),
    [focus, setFocus] = useState("Overview"),
    [zoom, setZoom] = useState(1),
    [mode, setMode] = useState("Inspect"),
    [selected, inspect] = useState(""),
    [inspectedWorld,setInspectedWorld] = useState<"fixed"|"dynamic">("dynamic"),
    [lane, setLane] = useState(""),
    [reset, showReset] = useState(false),
    [walk, showWalk] = useState(false),
    [expanded, expand] = useState(false),
    [note, setNote] = useState("");
  const worldName=viewMode==="Fixed Focus"?"fixed":"dynamic";
  const s=dual?.[worldName];
  const comparing=viewMode.includes("Compare");
  const [mentor,setMentor]=useState(false);
  const view = useRef<HTMLDivElement>(null);
  useEffect(connect, []);
  useEffect(() => {
    if (note) {
      const t = setTimeout(() => setNote(""), 2400);
      return () => clearTimeout(t);
    }
  }, [note]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setDrawer(false);
        expand(false);
        showWalk(false);
        showReset(false);
        inspect("");
        setLane("");
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);
  const inspection=comparing ? dual?.[inspectedWorld] : s;
  const v = inspection?.vehicles.find((v) => v.id === selected),
    m = inspection?.lanes[lane];
  const queues = Object.values(s?.approaches || {}).reduce(
    (a, m) => [a[0] + m.rawQueue, a[1] + m.pcuQueue],
    [0, 0],
  );
  const vp = geo
    ? {
        geo,
        worldName:worldName as "fixed"|"dynamic",
        s,
        night,
        focus,
        zoom,
        mode,
        selected,
        inspect: (id: string, origin:"fixed"|"dynamic"=worldName) => {
          setInspectedWorld(origin);
          inspect(id);
          setLane("");
        },
        laneClick: (id: string, origin:"fixed"|"dynamic"=worldName) => {
          setInspectedWorld(origin);
          if (mode === "Block" && live) command("TOGGLE_LANE_BLOCK", id);
          else {
            setLane(id);
            inspect("");
          }
        },
      }
    : undefined;
  const metrics = [
    {
      title: "Active vehicles",
      value: s?.vehicles.length,
      unit: "veh",
      Icon: CarFront,
      color: "teal",
    },
    {
      title: "Queued vehicles",
      value: s ? queues[0] : undefined,
      unit: s ? queues[1] + " PCU" : "PCU",
      Icon: ChartNoAxesColumnIncreasing,
      color: "coral",
    },
    {
      title: "Pedestrians",
      value: s?.pedestrians.length,
      unit: "people",
      Icon: Footprints,
      color: "blue",
    },
    {
      title: "Average wait",
      value: s?.stats.avgWaitAll?.toFixed(1),
      unit: "sec",
      Icon: Timer,
      color: "gold",
    },
  ];
  return (
    <div
      className={
        "app " + (night ? "night " : "") + (expanded ? "expanded" : "")
      }
    >
      <header>
        <div className="brandmark">
          <svg viewBox="0 0 34 34" fill="none" aria-hidden="true">
            <path
              d="M5 24L13 16H21L29 8M5 16L12 9H19M14 25H21L29 17"
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <strong className="brand">FlowSense</strong>
        <span className="module">
          M2 <i /> Dual SUMO
        </span>
        <span className="vline" />
        <span className="labname">Traffic optimization lab</span>
        <div className="headerRight">
          <button className="mentorLaunch" disabled={!geo} onClick={()=>setMentor(true)}>Mentor demo</button>
          <span
            className={
              "connection " + (live && s?.control.playing ? "online" : "")
            }
          >
            <i />
            {live
              ? s?.control.playing
                ? <><span style={{color:"#D95F4B"}}>●</span> Fixed <span style={{color:"#0D9488"}}>●</span> Dynamic</>
                : "Paused"
              : "Connecting"}
          </span>
          <span className="vline" />
          <button
            className="icon"
            aria-label={night ? "Switch to daylight" : "Switch to night"}
            title={night ? "Daylight" : "Night mode"}
            onClick={() => setNight(!night)}
          >
            {night ? <Moon /> : <Sun />}
          </button>
          <button
            className={"controlBtn " + (drawer ? "active" : "")}
            onClick={() => setDrawer(!drawer)}
          >
            <Settings2 />
            Controls
          </button>
        </div>
      </header>
      {mentor && geo && <MentorDemo geo={geo} close={()=>setMentor(false)} />}
      <main>
        <div className="titleRow">
          <div>
            <div className="breadcrumb">
              Simulation lab <span>/</span> Module 02
            </div>
            <h1>
              Corridor simulation
              <span className="baseline">
                <i /> {comparing?"Dual control":viewMode}
              </span>
            </h1>
          </div>
          <div className="playback">
            <select aria-label="View mode" value={viewMode} onChange={e=>{setViewMode(e.target.value);setFlat(e.target.value==="2D Compare");if(e.target.value.includes("Compare")&&focus==="Driver")setFocus("Overview")}}>
              {["Split Compare","Dynamic Focus","Fixed Focus","2D Compare"].map(m=><option key={m}>{m}</option>)}
            </select>
            <div className="tick">
              <Clock3 />
              <span>
                Tick <b>{String(s?.tick ?? 0).padStart(4, "0")}</b>
              </span>
              <em>{clock(s?.tick ?? 0)}</em>
            </div>
            <button
              disabled={!live}
              className="icon play"
              title={s?.control.playing ? "Pause" : "Play"}
              aria-label={s?.control.playing ? "Pause" : "Play"}
              onClick={() => command(s?.control.playing ? "PAUSE" : "PLAY")}
            >
              {s?.control.playing ? <Pause /> : <Play />}
            </button>
            <div className="popwrap">
              <button
                disabled={!live}
                className="icon"
                title="Reset simulation"
                onClick={() => showReset(!reset)}
              >
                <RotateCcw />
              </button>
              {reset && (
                <div className="menu">
                  {["same", "new"].map((v) => (
                    <button
                      key={v}
                      onClick={() => {
                        command("RESET", v);
                        showReset(false);
                      }}
                    >
                      {v === "same" ? "Same seed" : "New seed"}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <select
              disabled={!live}
              aria-label="Simulation speed"
              value={s?.control.speed || 1}
              onChange={(e) => command("SET_SPEED", +e.target.value)}
            >
              {[0.5, 1, 2, 5].map((v) => (
                <option key={v} value={v}>
                  {v}×
                </option>
              ))}
            </select>
            <button
              className="step"
              disabled={!live || s?.control.playing}
              onClick={() => command("STEP_ONCE")}
            >
              <SkipForward />
              +1 Step
            </button>
          </div>
        </div>
        <div className="workspace" ref={view}>
          <div className="viewport">
            {vp &&
              (comparing && dual ? <GraphicsBoundary fallback={<Compare p={vp} dual={dual} flat/>}><Compare p={vp} dual={dual} flat={flat}/></GraphicsBoundary> : flat ? (
                <Schematic {...vp} />
              ) : (
                <GraphicsBoundary fallback={<Schematic {...vp} />}>
                  <Diorama {...vp} />
                </GraphicsBoundary>
              ))}
            <div className="viewHeader">
              <div className="cameraGroup">
                <Focus size={15} />
                {cameras.map((c, i) => (
                  <button
                    key={c}
                    className={c === focus ? "chosen" : ""}
                    onClick={() => {
                      setFocus(c);
                      setZoom(1);
                    }}
                  >
                    {
                      ["Overview", "West J1", "Hub J2", "East J3", "Top-down"][
                        i
                      ]
                    }
                  </button>
                ))}
              </div>
              <div className="viewGroup">
                <button className={focus==="Driver"?"chosen":""} disabled={!s?.vehicles.length} onClick={()=>{setFlat(false);if(comparing)setViewMode("Dynamic Focus");setFocus("Driver")}}>Driver view</button>
                <button
                  className={!flat ? "chosen" : ""}
                  onClick={() => {setFlat(false);if(comparing)setViewMode("Split Compare")}}
                >
                  <Box />
                  3D Corridor
                </button>
                <button
                  className={flat ? "chosen" : ""}
                  onClick={() => {setFlat(true);if(comparing)setViewMode("2D Compare");if(focus==="Driver")setFocus("Top-down")}}
                >
                  <Map />
                  2D Schematic
                </button>
              </div>
            </div>
            {!live && (
              <div className="connectionBar" role="status">
                <Radio size={15} />
                <span>{connectionError || "Connecting to SUMO…"}</span>
              </div>
            )}
            {(note || error) && (
              <div className="notice" role="status">
                {error || note}
              </div>
            )}
            <div className="viewportBottom">
              <div className="legend">
                <span className="liveIcon" />
                <strong>Signal state</strong>
                <span>
                  <i className="green" />
                  Go
                </span>
                <span>
                  <i className="amber" />
                  Caution
                </span>
                <span>
                  <i className="red" />
                  Stop
                </span>
              </div>
              <div className="zoom">
                <button
                  aria-label="Zoom in"
                  onClick={() => setZoom(Math.min(3, zoom * 1.2))}
                >
                  <Plus />
                </button>
                <button
                  aria-label="Zoom out"
                  onClick={() => setZoom(Math.max(0.5, zoom / 1.2))}
                >
                  <Minus />
                </button>
                <button
                  aria-label="Expand viewport"
                  onClick={() => expand(!expanded)}
                >
                  {expanded ? <Minimize2 /> : <Maximize2 />}
                </button>
              </div>
            </div>
            {(v || m) && (
              <div className="inspector">
                <button
                  className="close"
                  aria-label="Close inspector"
                  onClick={() => {
                    inspect("");
                    setLane("");
                  }}
                >
                  <X />
                </button>
                <h3>{v ? v.id : lane}{comparing ? " · "+inspectedWorld : ""}</h3>
                {v ? (
                  <>
                    <p>
                      {v.type} · {v.pcu} PCU
                    </p>
                    <p>
                      {(v.speed * 3.6).toFixed(1)} km/h · Wait {v.waitTime}s
                    </p>
                    <code>{v.routeId}</code>
                  </>
                ) : (
                  m && (
                    <p>
                      {m.rawQueue} queued · {m.pcuQueue} PCU · {m.occupancy}%
                      occupied
                    </p>
                  )
                )}
              </div>
            )}
            {drawer && geo && (
              <Drawer geo={geo} s={s} close={() => setDrawer(false)} />
            )}
          </div>
          <div className="sceneCaption">
            <div>
              <span className="coordIcon">
                <Route size={15} />
              </span>
              <strong>Arterial corridor</strong>
              <span className="captionLine" />3 connected junctions{" "}
              <span className="dot">·</span> Left-hand traffic
            </div>
            <span>
              <MousePointer2 size={13} /> {focus === "Driver" ? "Following a vehicle · Select Overview to return" : "Drag to orbit · Scroll to zoom"}
            </span>
          </div>
        </div>
        <div className="dock">
          <div className="dockGroup">
            <div className="groupLabel">
              <Activity />
              Traffic demand
            </div>
            <div className="pillset">
              {presets.map((p, i) => (
                <button
                  disabled={!live}
                  key={p}
                  className={s?.control.preset === p ? "picked" : ""}
                  onClick={() => command("APPLY_PRESET", p)}
                >
                  <span className="bars">
                    {[0, 1, 2, 3].map((k) => (
                      <i
                        key={k}
                        style={{
                          height: 4 + k * 2,
                          opacity: k <= i ? 1 : 0.23,
                        }}
                      />
                    ))}
                  </span>
                  {p}
                </button>
              ))}
            </div>
          </div>
          <div className="dockGroup tools">
            <div className="groupLabel">
              <Settings2 />
              Scene tools
            </div>
            <div className="toolRow">
              <button
                className={mode === "Inspect" ? "toolOn" : ""}
                onClick={() => setMode("Inspect")}
              >
                <MousePointer2 />
                Inspect
              </button>
              <button
                className={mode === "Block" ? "toolOn" : ""}
                onClick={() => setMode("Block")}
              >
                <Construction />
                Block lane
              </button>
              <div className="popwrap">
                <button disabled={!live} onClick={() => showWalk(!walk)}>
                  <Footprints />
                  Request walk
                </button>
                {walk && (
                  <div className="menu up">
                    {Object.keys(geo?.junctions || {}).map((j) => (
                      <button
                        key={j}
                        onClick={() => {
                          const c = geo?.crossings.find((c) =>
                            c.id.startsWith(":" + j + "_"),
                          );
                          if (c) command("REQUEST_PED_WALK", c.id);
                          showWalk(false);
                          setNote("Walk requested at " + j);
                        }}
                      >
                        {j} crossing
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                title="Clear all lane blocks"
                disabled={!Object.keys(s?.blocks || {}).length}
                onClick={() => command("CLEAR_ALL_BLOCKS")}
              >
                <RotateCcw />
                Clear blocks
              </button>
            </div>
          </div>
        </div>
        <section className="telemetry">
          <div className="teleTitle">
            <span className="pulse">
              <Activity />
            </span>
            <div>
              <h3>Live telemetry</h3>
              <small>Corridor-wide metrics</small>
            </div>
          </div>
          {metrics.map(({ title, value, unit, Icon, color }) => (
            <div className="metric" key={title}>
              <span className={"metricIcon " + color}>
                <Icon />
              </span>
              <div>
                <small>{title}</small>
                <strong>
                  {value ?? "—"} <em>{unit}</em>
                </strong>
              </div>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

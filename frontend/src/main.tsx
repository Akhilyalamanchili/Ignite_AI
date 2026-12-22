import { Compare } from "./components/Compare";
import { MentorDemo } from "./components/MentorDemo";
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Presentation,
  Eraser,
  ListOrdered,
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
import "./dashboard.css";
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
    [viewMode, setViewMode] = useState("Dynamic Focus"),
    [night, setNight] = useState(false),
    [flat, setFlat] = useState(false),
    [drawer, setDrawer] = useState(false),
    [focus, setFocus] = useState("Overview"),
    [zoom, setZoom] = useState(1.75),
    [mode, setMode] = useState("Inspect"),
    [selected, inspect] = useState(""),
    [inspectedWorld,setInspectedWorld] = useState<"fixed"|"dynamic">("dynamic"),
    [lane, setLane] = useState(""),
    [reset, showReset] = useState(false),
    [walk, showWalk] = useState(false),
    [expanded, expand] = useState(false),
    [note, setNote] = useState("");
  const noteTimer = useRef<number | undefined>(undefined);
  const notify = useCallback((message: string) => {
    window.clearTimeout(noteTimer.current);
    setNote(message);
    noteTimer.current = window.setTimeout(() => setNote(""), 3000);
  }, []);
  const worldName=viewMode==="Fixed Focus"?"fixed":"dynamic";
  const s=dual?.[worldName];
  const comparing=viewMode.includes("Compare");
  const [mentor,setMentor]=useState(false);
  const view = useRef<HTMLDivElement>(null);
  useEffect(connect, []);
  useEffect(() => () => window.clearTimeout(noteTimer.current), []);
  useEffect(() => {
    if (error) notify(error);
  }, [error, notify]);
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
      unit: "veh",
      Icon: ListOrdered,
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
        <div className="brandLogo">
          <svg className="brandLogoFilters" width="0" height="0" aria-hidden="true">
            <defs>
              <filter id="flowsense-night" colorInterpolationFilters="sRGB">
                <feColorMatrix type="matrix" values="
                   .05 0 0 0 .95
                  -.47 0 .47 0 .93
                  -.88 0 .88 0 .88
                   0 0 -1.06 0 1" />
              </filter>
            </defs>
          </svg>
          <img src="/flowsense-logo.png" alt="FlowSense" />
        </div>
        <span className="module">M2 / Dual SUMO</span>
        <div className="headerRight">

          <span
            className={
              "connection " + (live && s?.control.playing ? "online" : "")
            }
          >
            <i />
            {live
              ? s?.control.playing
                ? <><span style={{color:"#23ad80"}}>●</span> Fixed <span style={{color:"#23ad80"}}>●</span> Dynamic</>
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
            {night ? <Sun /> : <Moon />}
          </button>
          <button className="mentorLaunch" disabled={!geo} onClick={()=>setMentor(true)}><Presentation/> Mentor demo</button>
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
          <select className="viewModeSelect" aria-label="View mode" value={viewMode} onChange={e => {
            const nextMode = e.target.value;
            setViewMode(nextMode);
            setFlat(nextMode === "2D Compare");
            if (nextMode.includes("Compare") && focus === "Driver") setFocus("Overview");
          }}>
            {["Split Compare", "Dynamic Focus", "Fixed Focus", "2D Compare"].map(mode => <option key={mode}>{mode}</option>)}
          </select>
          <h1>Corridor simulation</h1>
          <div className="playback">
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
              Step
            </button>
          </div>
        </div>
        <section className="telemetry" aria-label="Live corridor metrics">
          {metrics.map(({title,value,unit,Icon}) => <div className="metric" key={title}>
            <small><Icon/> {title}</small><strong>{value ?? "—"} <em>{unit}</em></strong>
          </div>)}
        </section>
        <div className="workspace" ref={view}>
            <div className="viewHeader">
              <div className="cameraGroup">

                {cameras.map((c, i) => (
                  <button
                    key={c}
                    className={c === focus ? "chosen" : ""}
                    onClick={() => {
                      setFocus(c);
                      setZoom(c === "Overview" ? 1.75 : 1);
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
                <button className={focus==="Driver"?"chosen":""} disabled={!s?.vehicles.length} onClick={()=>{setFlat(false);if(comparing)setViewMode("Dynamic Focus");setFocus("Driver")}}><CarFront/>Driver view</button>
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
          <div className="viewport">
            <div className="mapSurface">
              {vp &&
                (comparing && dual ? <GraphicsBoundary fallback={<Compare p={vp} dual={dual} flat/>}><Compare p={vp} dual={dual} flat={flat}/></GraphicsBoundary> : flat ? (
                  <Schematic {...vp} />
                ) : (
                  <GraphicsBoundary fallback={<Schematic {...vp} />}>
                    <Diorama {...vp} />
                  </GraphicsBoundary>
                ))}
            </div>
            {!live && (
              <div className="connectionBar" role="status">
                <Radio size={15} />
                <span>{connectionError || "Connecting to SUMO…"}</span>
              </div>
            )}
            {note && (
              <div className="notice" role="status" style={{ pointerEvents: "none", zIndex: 10 }}>
                {note}
              </div>
            )}
            <div className="viewportBottom">
              <div className="legend">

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
                aria-pressed={mode === "Inspect"}
                onClick={() => {
                  showWalk(false);
                  setMode("Inspect");
                  if (mode === "Block") notify("Click a lane or vehicle to inspect it.");
                }}
              >
                <MousePointer2 />
                Inspect
              </button>
              <button
                className={mode === "Block" ? "toolOn" : ""}
                aria-pressed={mode === "Block"}
                disabled={!live}
                onClick={() => {
                  showWalk(false);
                  setLane("");
                  inspect("");
                  setMode("Block");
                  notify("Click any highlighted lane to toggle a barricade.");
                }}
              >
                <Construction />
                Block lane
              </button>
              <div className="popwrap">
                <button disabled={!live} aria-expanded={walk} onClick={() => showWalk(!walk)}>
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
                          showWalk(false);
                          if (!c || !live) {
                            notify("Walk request unavailable at " + j);
                            return;
                          }
                          command("REQUEST_PED_WALK", c.id);
                          notify("Walk requested at " + j);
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
                disabled={!live || !Object.keys(s?.blocks || {}).length}
                onClick={() => {
                  showWalk(false);
                  command("CLEAR_ALL_BLOCKS");
                  notify("Clearing all lane blocks…");
                }}
              >
                <Eraser />
                Clear blocks
              </button>
            </div>
          </div>
        </div>

      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);

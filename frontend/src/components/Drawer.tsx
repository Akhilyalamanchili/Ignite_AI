import { useState } from "react";
import { X, SlidersHorizontal } from "lucide-react";
import type { Geometry, Snapshot } from "../types/sim";
import { command } from "../store/useSimStore";
export function Drawer({
  geo,
  s,
  close,
}: {
  geo: Geometry;
  s?: Snapshot;
  close: () => void;
}) {
  const [tab, set] = useState("Traffic"),
    [seed, setSeed] = useState(String(s?.control.seed ?? 42)),
    [junction, setJ] = useState("J2");
  const incoming = geo.lanes.filter((l) => l.junction === junction);
  return (
    <aside className="drawer">
      <div className="drawerTitle">
        <SlidersHorizontal size={17} />
        <h3>Lab controls</h3>
        <button onClick={close} aria-label="Close controls">
          <X size={17} />
        </button>
      </div>
      <div className="tabs">
        {["Traffic", "State", "System"].map((t) => (
          <button
            key={t}
            className={t === tab ? "sel" : ""}
            onClick={() => set(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {!s ? (
        <p>Waiting for SUMO connection…</p>
      ) : (
        <>
          {tab !== "System" && (
            <select
              aria-label="Junction"
              value={junction}
              onChange={(e) => setJ(e.target.value)}
            >
              {Object.keys(geo.junctions).map((j, i) => (
                <option key={j} value={j}>
                  {["West junction", "Central hub", "East junction"][i]} · {j}
                </option>
              ))}
            </select>
          )}
          {tab === "Traffic" && (
            <>
              <h4>
                Arrival volume <small>veh/min</small>
              </h4>
              {Object.entries(s.control.volumes)
                .filter(([id]) => id.endsWith(junction))
                .map(([id, v]) => (
                  <label key={id} className="slider">
                    {id}
                    <input
                      type="range"
                      min="0"
                      max="120"
                      value={v}
                      onChange={(e) =>
                        command("SET_VOLUMES", { [id]: +e.target.value })
                      }
                    />
                    <b>{v}</b>
                  </label>
                ))}
              <h4>
                Vehicle mix <small>relative weights</small>
              </h4>
              {Object.entries(s.control.mix).map(([id, v]) => (
                <label key={id} className="slider">
                  {id}
                  <input
                    type="range"
                    min="0"
                    max="100"
                    value={v}
                    onChange={(e) =>
                      command("SET_MIX", { [id]: +e.target.value })
                    }
                  />
                  <b>{v}</b>
                </label>
              ))}
              <h4>Lane closures</h4>
              <div className="wrap">
                {incoming.map((l) => (
                  <button
                    key={l.id}
                    className={s.blocks[l.id] ? "blocked" : ""}
                    onClick={() => command("TOGGLE_LANE_BLOCK", l.id)}
                  >
                    {l.edgeId} · L{l.index}
                  </button>
                ))}
              </div>
              <h4>Request pedestrian walk</h4>
              <div className="wrap">
                {geo.crossings
                  .filter((c) => c.id.startsWith(":" + junction + "_"))
                  .map((c, i) => (
                    <button
                      key={c.id}
                      onClick={() => command("REQUEST_PED_WALK", c.id)}
                    >
                      Crossing {i + 1}
                    </button>
                  ))}
              </div>
            </>
          )}
          {tab === "State" && (
            <>
              <h4>Approach state</h4>
              <p>
                {s.signals[junction]?.phase} · {s.signals[junction]?.remaining}s
                remaining
              </p>
              {Object.entries(s.approaches)
                .filter(([id]) => id.endsWith(junction))
                .map(([id, m]) => (
                  <section className="approach" key={id}>
                    <strong>{id}</strong>
                    <span>{m.occupancy}% occupied</span>
                    <progress max={100} value={m.occupancy} />
                    <div>
                      {m.rawQueue} queued · {m.pcuQueue} PCU
                    </div>
                    <div>
                      Density {m.densityPcuPerKmPerOpenLane ?? "closed"}{" "}
                      PCU/km/open lane
                    </div>
                    <div>Longest wait {m.maxWait}s</div>
                  </section>
                ))}
              <h4>Corridor spillback</h4>
              {Object.entries(s.corridors).map(([id, v]) => (
                <p key={id}>
                  {id} <b>{Math.round(v * 100)}%</b>
                </p>
              ))}
              <h4>Run metrics</h4>
              <p>
                {s.stats.throughputVehPerMin} veh/min ·{" "}
                {s.stats.throughputPcuPerMin} PCU/min
              </p>
              <p>Maximum approach queue {s.stats.maxQueueOverall}</p>
            </>
          )}
          {tab === "System" && (
            <>
              <h4>Random seed</h4>
              <div className="seed">
                <input
                  aria-label="Random seed"
                  type="number"
                  min="0"
                  max="2147483647"
                  value={seed}
                  onChange={(e) => setSeed(e.target.value)}
                />
                <button onClick={() => command("RESET", Number(seed))}>
                  Reset
                </button>
              </div>
              <h4>Sublane model</h4>
              <p>
                SL2015 · 0.8 m resolution
                <br />4 sublanes per 3.2 m motor lane
              </p>
              <h4>Fixed-cycle timing</h4>
              {Object.entries(s.control.config).map(([k, v]) => (
                <p key={k}>
                  {k} <b>{v}s</b>
                </p>
              ))}
              <h4>Native SUMO viewer</h4>
              <code>.venv/bin/python -m backend.app --gui</code>
              <h4>Module 2 / 3 ready</h4>
              <p>
                SignalController accepts a TickSnapshot each second. Live poses
                and metrics stream on <code>/ws/sim</code>.
              </p>
            </>
          )}
        </>
      )}
    </aside>
  );
}

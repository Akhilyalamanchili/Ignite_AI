import { Decisions, Algorithm } from "./Module2Panels";
import { useState } from "react";
import { X, SlidersHorizontal } from "lucide-react";
import type { Geometry, Snapshot } from "../types/sim";
import { command, useSim } from "../store/useSimStore";
export function Drawer({
  geo,
  s,
  close,
}: {
  geo: Geometry;
  s?: Snapshot;
  close: () => void;
}) {
  const dual=useSim(s=>s.dual);
  const [tab, set] = useState("Traffic"),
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
        {["Traffic", "Decisions", "Algorithm"].map((t) => (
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
          {(tab === "Traffic" || tab === "Algorithm") && (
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
          {tab === "Decisions" && <Decisions />}
          {tab === "Algorithm" && dual && <Algorithm dual={dual} tls={junction} />}
        </>
      )}
    </aside>
  );
}

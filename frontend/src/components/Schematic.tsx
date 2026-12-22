import { useEffect, useRef } from "react";
import type { Point, Pose } from "../types/sim";
import type { ViewProps } from "./Diorama";
import { frameFor } from "../store/useSimStore";
export function Schematic(p: ViewProps & {sharedHover?:string; onHover?:(lane:string)=>void}) {
  const ref = useRef<HTMLCanvasElement>(null),
    hits = useRef<{ x: number; y: number; id: string; vehicle: boolean }[]>([]);
  useEffect(() => {
    const frames=frameFor(p.worldName);
    const el = ref.current!,
      ctx = el.getContext("2d")!;
    let handle = 0;
    const old = new Map<string, Pose>(
      [
        ...(frames.previous?.vehicles || []),
        ...(frames.previous?.pedestrians || []),
      ].map((v) => [v.id, v]),
    );
    function paint() {
      const w = el.clientWidth,
        h = el.clientHeight,
        dpr = Math.min(devicePixelRatio, 2);
      if (
        el.width !== Math.round(w * dpr) ||
        el.height !== Math.round(h * dpr)
      ) {
        el.width = Math.round(w * dpr);
        el.height = Math.round(h * dpr);
      }
      const z =
        Math.min(
          w / (p.focus.startsWith("J") ? 155 : 450),
          h / (p.focus.startsWith("J") ? 110 : 190),
        ) * p.zoom;
      const center = p.geo.junctions[p.focus]?.center[0] || 0;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = p.night ? "#1b2c34" : "#e7ebdf";
      ctx.fillRect(0, 0, w, h);
      const xy = ([x, y]: Point): Point => [
        w / 2 + (x - center) * z,
        h / 2 - y * z,
      ];
      const path = (pts: Point[], col: string, width = 0) => {
        ctx.beginPath();
        pts.forEach((pt, i) => {
          const [x, y] = xy(pt);
          if (i) ctx.lineTo(x, y);
          else ctx.moveTo(x, y);
        });
        if (width) {
          ctx.strokeStyle = col;
          ctx.lineWidth = width * z;
          ctx.stroke();
        } else {
          ctx.fillStyle = col;
          ctx.fill();
        }
      };
      hits.current = [];
      for (const l of p.geo.sidewalks) path(l.shape, "#c9b498", l.width);
      for (const l of p.geo.lanes) {
        path(
          l.shape,
          p.sharedHover===l.id?"#57bdb2":p.s?.blocks[l.id] ? "#F97316" : "#4c575b",
          l.width - 0.07,
        );
        const [a, b] = [xy(l.shape[0]), xy(l.stopLine)];
        for (let i = 0; i <= 1; i += 0.025)
          hits.current.push({
            x: a[0] + (b[0] - a[0]) * i,
            y: a[1] + (b[1] - a[1]) * i,
            id: l.id,
            vehicle: false,
          });
      }
      for (const j of Object.values(p.geo.junctions))
        path(j.polygon, "#4c575b");
      for (const c of p.geo.crossings) {
        ctx.setLineDash([0.52 * z, 0.52 * z]);
        path(c.shape, "#faf9ee", c.width);
        ctx.setLineDash([]);
      }
      const t = Math.min(
        1,
        ((performance.now() - frames.time) * (p.s?.control.speed || 1)) / 1000,
      );
      for (const v of [...(p.s?.vehicles || []), ...(p.s?.pedestrians || [])]) {
        const prev = old.get(v.id) || v,
          [x, y] = xy([
            prev.x + (v.x - prev.x) * t,
            prev.y + (v.y - prev.y) * t,
          ]);
        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(
          ((prev.angle + (((v.angle - prev.angle + 540) % 360) - 180) * t) *
            Math.PI) /
            180,
        );
        const ped = v.id.startsWith("p");
        ctx.fillStyle =
          v.id === p.selected
            ? "#15d3bf"
            : ped
              ? "#f09c77"
              : v.speed < 0.5
                ? "#eb8371"
                : "#8eded0";
        ctx.fillRect(-z * 0.58, 0, 1.16 * z, (ped ? 0.7 : 3) * z);
        ctx.restore();
        if (!ped && p.mode !== "Block")
          hits.current.push({ x, y, id: v.id, vehicle: true });
      }
      for (const j of Object.values(p.geo.junctions)) {
        const sig = p.s?.signals[j.id];
        ctx.font = "bold 11px sans-serif";
        const [x, y] = xy(j.center);
        ctx.fillStyle = "#fff";
        ctx.fillText(j.id, x - 7, y + 4);
        for (const [i, link] of Object.entries(j.links)) {
          const l = p.geo.lanes.find((l) => l.id === link.fromLane);
          if (!l) continue;
          const [sx, sy] = xy(l.stopLine);
          ctx.fillStyle =
            { g: "#22C55E", y: "#F59E0B", r: "#EF4444" }[
              sig?.stateStr[Number(i)]?.toLowerCase() || "r"
            ] || "#f26a60";
          ctx.fillRect(sx - 2, sy - 2, 4, 4);
        }
      }
      handle = requestAnimationFrame(paint);
    }
    paint();
    return () => cancelAnimationFrame(handle);
  }, [p]);
  return (
    <canvas
      ref={ref}
      aria-label="Live two-dimensional corridor schematic"
      className="schematic"
      onPointerLeave={()=>p.onHover?.("")}
      onPointerMove={e=>{
        if(!p.onHover)return;
        const r=e.currentTarget.getBoundingClientRect(),x=e.clientX-r.left,y=e.clientY-r.top;
        let closest="",distance=7;
        for(const hit of hits.current){
          const d=Math.hypot(hit.x-x,hit.y-y);
          if(!hit.vehicle&&d<distance){distance=d;closest=hit.id}
        }
        p.onHover(closest);
      }}
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect(),
          x = e.clientX - r.left,
          y = e.clientY - r.top;
        const near = hits.current
          .map((h) => ({ ...h, d: Math.hypot(h.x - x, h.y - y) }))
          .filter((h) => h.d < 7)
          .sort(
            (a, b) => Number(b.vehicle) - Number(a.vehicle) || a.d - b.d,
          )[0];
        if (near) (near.vehicle ? p.inspect : p.laneClick)(near.id);
      }}
    />
  );
}

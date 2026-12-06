import { cn } from "@/lib/utils";

/**
 * Procedural topographic contours: the one decorative element in the product.
 * Deterministic, server-rendered, no client JS. Every fifth ring is an
 * "index contour" (heavier), as on printed survey maps.
 */
type Hill = { cx: number; cy: number; rings: number; start: number; step: number; seed: number };

const HILLS: Hill[] = [
  { cx: 520, cy: 330, rings: 16, start: 26, step: 17, seed: 0.8 },
  { cx: 170, cy: 640, rings: 9, start: 22, step: 19, seed: 3.1 },
];
export const STAKE = { cx: HILLS[0].cx, cy: HILLS[0].cy };

function ringPath(h: Hill, i: number): string {
  const n = 64;
  const r = h.start + i * h.step;
  const pts: [number, number][] = [];
  for (let k = 0; k < n; k++) {
    const t = (k / n) * Math.PI * 2;
    const wobble =
      1 +
      0.09 * Math.sin(2 * t + h.seed + i * 0.12) +
      0.06 * Math.sin(3 * t + h.seed * 1.7 - i * 0.09) +
      0.035 * Math.sin(5 * t + h.seed * 2.3 + i * 0.2);
    const rr = r * wobble;
    pts.push([h.cx + rr * Math.cos(t) * 1.15, h.cy + rr * Math.sin(t)]);
  }
  const f = (v: number) => v.toFixed(1);
  // Closed Catmull-Rom spline converted to cubic Béziers.
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let k = 0; k < n; k++) {
    const p0 = pts[(k - 1 + n) % n];
    const p1 = pts[k];
    const p2 = pts[(k + 1) % n];
    const p3 = pts[(k + 2) % n];
    d +=
      `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(p1[1] + (p2[1] - p0[1]) / 6)} ` +
      `${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(p2[1] - (p3[1] - p1[1]) / 6)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return `${d}Z`;
}

const CONTOURS = HILLS.flatMap((h, hi) =>
  Array.from({ length: h.rings }, (_, i) => ({
    key: `${hi}-${i}`,
    d: ringPath(h, i),
    index: i % 5 === 0,
  })),
);

export function ContourField({ className, marker = true }: { className?: string; marker?: boolean }) {
  return (
    <svg
      viewBox="0 0 800 800"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
      className={cn("pointer-events-none", className)}
    >
      <g fill="none" stroke="currentColor">
        {CONTOURS.map((c) => (
          <path key={c.key} d={c.d} strokeWidth={c.index ? 1.8 : 1} opacity={c.index ? 0.9 : 0.5} />
        ))}
      </g>
      {marker ? (
        <g>
          <circle
            cx={STAKE.cx}
            cy={STAKE.cy}
            r="16"
            className="fill-accent/30 [transform-box:fill-box] origin-center motion-safe:animate-ping"
          />
          <circle cx={STAKE.cx} cy={STAKE.cy} r="6" className="fill-accent" />
        </g>
      ) : null}
    </svg>
  );
}

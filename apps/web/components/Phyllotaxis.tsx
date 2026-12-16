/**
 * A sunflower-head spiral: 610 dots (a Fibonacci number), each turned the
 * golden angle from the last. It's the same lattice the hero globe is built
 * on, laid flat.
 */
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const COUNT = 610;
const dots = Array.from({ length: COUNT }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / COUNT) * 48;
  const a = i * GOLDEN;
  return { x: +(50 + Math.cos(a) * r).toFixed(2), y: +(50 + Math.sin(a) * r).toFixed(2), r: +(0.16 + (i / COUNT) * 0.34).toFixed(2) };
});

export function Phyllotaxis({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={"phyllo" + (className ? " " + className : "")}>
      {dots.map((d, i) => (
        <circle key={i} cx={d.x} cy={d.y} r={d.r} />
      ))}
    </svg>
  );
}

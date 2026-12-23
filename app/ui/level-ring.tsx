import type { ReactNode } from "react";

/** An avatar on a ring in its Level's colour, with «Level N» on a small pill at the foot of the ring: says the Level
    where a picture is big enough, so no «Level N» label is needed beside the name. Styles: app/levels.css. */
export function LevelRing({ level, className = "", children }: { level: number; className?: string; children: ReactNode }) {
  const lv = level === 1 ? 1 : 2;
  return <span className={`lv-ring lv-${lv}${className ? ` ${className}` : ""}`}>{children}<b className="lv-ring-tag">Level {lv}</b></span>;
}

import type { ReactNode } from "react";
import { usePointerTilt } from "../hooks/usePointerTilt";

interface Glass3DCardProps {
  children: ReactNode;
  className?: string;
  innerClassName?: string;
  maxTilt?: number;
  maxShift?: number;
  paused?: boolean;
  "data-reveal"?: "left" | "right" | "up";
  style?: React.CSSProperties;
}

export default function Glass3DCard({
  children,
  className = "",
  innerClassName = "",
  maxTilt = 5.5,
  maxShift = 10,
  paused = false,
  "data-reveal": dataReveal,
  style,
}: Glass3DCardProps) {
  const tiltHandlers = usePointerTilt({
    maxTilt,
    maxShift,
    disabled: paused,
  });

  return (
    <div
      className={`landing-v2-3d-shell group relative [perspective:1400px] ${className}`}
      data-reveal={dataReveal}
      style={style}
      {...tiltHandlers}
    >
      <div
        className={`landing-v2-glass landing-v2-3d-prism relative overflow-hidden rounded-[26px] ${innerClassName}`}
      >
        <div
          className="landing-v2-glare pointer-events-none absolute inset-0 z-20 rounded-[inherit]"
          aria-hidden="true"
        />
        {children}
      </div>
    </div>
  );
}

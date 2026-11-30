import { useEffect, useRef } from "react";

const effectIsSupported = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  typeof window.requestAnimationFrame === "function" &&
  window.matchMedia("(pointer: fine)").matches &&
  !window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export const usePointerTilt = ({
  maxTilt = 7,
  maxShift = 10,
  disabled = false,
} = {}) => {
  const frameRef = useRef(0);

  useEffect(
    () => () => {
      if (
        frameRef.current &&
        typeof window.cancelAnimationFrame === "function"
      ) {
        window.cancelAnimationFrame(frameRef.current);
      }
    },
    [],
  );

  const reset = (element) => {
    if (frameRef.current && typeof window.cancelAnimationFrame === "function") {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
    element.style.setProperty("--tilt-x", "0deg");
    element.style.setProperty("--tilt-y", "0deg");
    element.style.setProperty("--pointer-x", "0px");
    element.style.setProperty("--pointer-y", "0px");
    element.style.setProperty("--glare-x", "50%");
    element.style.setProperty("--glare-y", "50%");
    element.style.setProperty("--glare-opacity", "0");
  };

  return {
    onPointerMove: (event) => {
      if (disabled || !effectIsSupported()) {
        return;
      }

      const element = event.currentTarget;
      const { left, top, width, height } = element.getBoundingClientRect();

      if (
        !width ||
        !height ||
        !Number.isFinite(event.clientX) ||
        !Number.isFinite(event.clientY)
      ) {
        return;
      }

      const relX = Math.max(0, Math.min(1, (event.clientX - left) / width));
      const relY = Math.max(0, Math.min(1, (event.clientY - top) / height));
      const x = relX - 0.5;
      const y = relY - 0.5;

      if (frameRef.current) {
        window.cancelAnimationFrame(frameRef.current);
      }

      frameRef.current = window.requestAnimationFrame(() => {
        element.style.setProperty(
          "--tilt-x",
          `${(-y * maxTilt).toFixed(2)}deg`,
        );
        element.style.setProperty("--tilt-y", `${(x * maxTilt).toFixed(2)}deg`);
        element.style.setProperty(
          "--pointer-x",
          `${(x * maxShift).toFixed(2)}px`,
        );
        element.style.setProperty(
          "--pointer-y",
          `${(y * maxShift).toFixed(2)}px`,
        );
        element.style.setProperty("--glare-x", `${(relX * 100).toFixed(2)}%`);
        element.style.setProperty("--glare-y", `${(relY * 100).toFixed(2)}%`);
        element.style.setProperty("--glare-opacity", "1");
      });
    },
    onPointerLeave: (event) => {
      if (disabled || !effectIsSupported()) {
        return;
      }
      reset(event.currentTarget);
    },
  };
};

import { useEffect, useRef, useState } from "react";

const NON_TEXT_INPUT_TYPES = new Set([
  "button",
  "checkbox",
  "color",
  "date",
  "datetime-local",
  "file",
  "hidden",
  "image",
  "month",
  "radio",
  "range",
  "reset",
  "submit",
  "time",
  "week",
]);

const KEYBOARD_SHRINK_THRESHOLD = 140;
const KEYBOARD_RESTORE_TOLERANCE = 80;

export function isTextInputElement(
  element: Element | null | undefined,
): boolean {
  if (!element || !(element instanceof HTMLElement)) return false;
  if (element.isContentEditable) return true;
  if (element.tagName === "TEXTAREA") {
    return !(element as HTMLTextAreaElement).readOnly;
  }
  if (element.tagName === "INPUT") {
    const input = element as HTMLInputElement;
    if (input.readOnly) return false;
    const type = (input.getAttribute("type") || "text").toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function readViewportHeight(): number | null {
  if (typeof window === "undefined") return null;
  const height = window.visualViewport?.height ?? window.innerHeight;
  return Number.isFinite(height) && height > 0 ? Math.round(height) : null;
}

export interface MobileViewportState {
  isKeyboardOpen: boolean;
  viewportHeight: number | null;
}

/**
 * Tracks mobile virtual keyboard visibility and visual viewport height so the
 * V2 mobile shell can hide bottom navigation while typing and lock chat height
 * to the actual unobstructed viewport across Android Chrome and iOS Safari.
 */
export function useMobileViewport(enabled: boolean): MobileViewportState {
  const [rawKeyboardOpen, setRawKeyboardOpen] = useState(false);
  const [rawViewportHeight, setRawViewportHeight] = useState<number | null>(
    () => (enabled ? readViewportHeight() : null),
  );

  const isFocusedRef = useRef(false);
  const dismissedWhileFocusedRef = useRef(false);
  const viewportShrunkRef = useRef(false);
  const baselineHeightRef = useRef<number>(readViewportHeight() ?? 0);

  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;

    let interacted = false;
    const initialHeight = readViewportHeight();
    if (initialHeight !== null) {
      baselineHeightRef.current = initialHeight;
    }

    const syncInitial = () => {
      const current = readViewportHeight();
      if (current !== null) {
        if (!interacted) baselineHeightRef.current = current;
        setRawViewportHeight(current);
      }
      if (!interacted) {
        const focused = isTextInputElement(document.activeElement);
        isFocusedRef.current = focused;
        dismissedWhileFocusedRef.current = false;
        viewportShrunkRef.current = false;
        setRawKeyboardOpen(focused);
      }
    };

    const rafInit = requestAnimationFrame(syncInitial);
    let blurRaf: number | null = null;

    const cancelBlurCheck = () => {
      if (blurRaf !== null) {
        cancelAnimationFrame(blurRaf);
        blurRaf = null;
      }
    };

    const handleFocusIn = (event: FocusEvent) => {
      const target =
        event.target instanceof Element ? event.target : document.activeElement;
      if (!isTextInputElement(target)) return;
      interacted = true;
      cancelBlurCheck();
      isFocusedRef.current = true;
      dismissedWhileFocusedRef.current = false;
      setRawKeyboardOpen(true);
    };

    const handleFocusOut = () => {
      interacted = true;
      cancelBlurCheck();
      blurRaf = requestAnimationFrame(() => {
        blurRaf = null;
        const stillTextFocused = isTextInputElement(document.activeElement);
        isFocusedRef.current = stillTextFocused;
        if (!stillTextFocused) {
          dismissedWhileFocusedRef.current = false;
          viewportShrunkRef.current = false;
          setRawKeyboardOpen(false);
        }
      });
    };

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target || !isTextInputElement(target)) return;
      interacted = true;
      if (isFocusedRef.current && dismissedWhileFocusedRef.current) {
        dismissedWhileFocusedRef.current = false;
        setRawKeyboardOpen(true);
      }
    };

    const handleViewportResize = () => {
      const current = readViewportHeight();
      if (current === null) return;
      setRawViewportHeight(current);

      if (!isFocusedRef.current) {
        if (current > baselineHeightRef.current || !viewportShrunkRef.current) {
          baselineHeightRef.current = current;
        }
        return;
      }

      if (current > baselineHeightRef.current) {
        baselineHeightRef.current = current;
      }

      const delta = baselineHeightRef.current - current;
      if (delta >= KEYBOARD_SHRINK_THRESHOLD) {
        viewportShrunkRef.current = true;
        dismissedWhileFocusedRef.current = false;
        setRawKeyboardOpen(true);
      } else if (
        viewportShrunkRef.current &&
        delta <= KEYBOARD_RESTORE_TOLERANCE
      ) {
        viewportShrunkRef.current = false;
        dismissedWhileFocusedRef.current = true;
        setRawKeyboardOpen(false);
      }
    };

    const handleOrientationChange = () => {
      viewportShrunkRef.current = false;
      const current = readViewportHeight();
      if (current !== null) {
        baselineHeightRef.current = current;
        setRawViewportHeight(current);
      }
    };

    document.addEventListener("focusin", handleFocusIn, true);
    document.addEventListener("focusout", handleFocusOut, true);
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("resize", handleViewportResize);
    window.addEventListener("orientationchange", handleOrientationChange);
    const visualViewport = window.visualViewport;
    visualViewport?.addEventListener("resize", handleViewportResize);

    return () => {
      cancelAnimationFrame(rafInit);
      cancelBlurCheck();
      document.removeEventListener("focusin", handleFocusIn, true);
      document.removeEventListener("focusout", handleFocusOut, true);
      document.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("resize", handleViewportResize);
      window.removeEventListener("orientationchange", handleOrientationChange);
      visualViewport?.removeEventListener("resize", handleViewportResize);
    };
  }, [enabled]);

  return {
    isKeyboardOpen: enabled && rawKeyboardOpen,
    viewportHeight: enabled ? rawViewportHeight : null,
  };
}

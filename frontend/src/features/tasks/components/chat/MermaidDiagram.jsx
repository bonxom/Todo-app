import { useTranslation } from "react-i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import mermaid from "mermaid";
import { generateUUID } from "@/shared/utils/id";
import { useTheme } from "@/shared/theme/theme";
import {
  AlertCircle,
  Check,
  Code,
  Copy,
  Download,
  Eye,
  Maximize2,
  Minus,
  Plus,
  X,
} from "lucide-react";

const MAX_INLINE_HEIGHT_PX = 420;

export function sanitizeMermaidForRender(rawCode) {
  let code = typeof rawCode === "string" ? rawCode.trim() : "";
  // Strip YAML frontmatter and %%{init:...}%% blocks so model directives cannot override securityLevel or theme.
  code = code.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, "");
  code = code.replace(/%%\{[\s\S]*?\}%%/g, "");
  // Strip model-authored style/classDef lines so app-owned Orbit tokens and status classes stay authoritative.
  code = code.replace(/^\s*(?:classDef|style)\s+.*$/gim, "");
  return code.trim();
}

function readToken(styles, names, fallback) {
  if (styles) {
    for (const name of names) {
      const val = styles.getPropertyValue(name)?.trim();
      if (val) return val;
    }
  }
  return fallback;
}

function buildOrbitThemeConfig(hostEl, isDark) {
  const effectiveDark =
    isDark ||
    (typeof document !== "undefined" &&
      document.documentElement.getAttribute("data-theme") === "dark");
  const styles =
    typeof window !== "undefined" && typeof getComputedStyle === "function"
      ? getComputedStyle(hostEl ?? document.documentElement)
      : null;

  const fontFamily = readToken(
    styles,
    ["--font-sans"],
    'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  );
  const ink = readToken(
    styles,
    ["--v2-ink", "--color-text"],
    effectiveDark ? "#eef2f6" : "#1f2328",
  );
  const surface = readToken(
    styles,
    ["--v2-surface-solid", "--color-surface"],
    effectiveDark ? "#172131" : "#ffffff",
  );
  const surfaceMuted = readToken(
    styles,
    ["--v2-surface-subtle", "--color-surface-muted"],
    effectiveDark ? "#1e2c40" : "#f1f3f5",
  );
  const border = readToken(
    styles,
    ["--v2-border", "--color-line"],
    effectiveDark ? "#344459" : "#d9dee5",
  );
  const accent = readToken(
    styles,
    ["--v2-accent", "--color-accent"],
    effectiveDark ? "#80b4d4" : "#456b8c",
  );
  const accentInk = readToken(
    styles,
    ["--v2-accent-ink", "--chat-user-text"],
    effectiveDark ? "#0f172a" : "#ffffff",
  );

  const mindmapScale = effectiveDark
    ? {
        cScale0: "#1e4b45",
        cScale1: "#173452",
        cScale2: "#14383b",
        cScale3: "#26254a",
        cScale4: "#3b2f19",
        cScale5: "#3f212d",
        cScale6: "#1c2f42",
        cScale7: "#183a2c",
        cScaleLabel0: ink,
        cScaleLabel1: ink,
        cScaleLabel2: ink,
        cScaleLabel3: ink,
        cScaleLabel4: ink,
        cScaleLabel5: ink,
        cScaleLabel6: ink,
        cScaleLabel7: ink,
        cScalePeer0: accent,
        cScalePeer1: "#3b72a8",
        cScalePeer2: "#2e8480",
        cScalePeer3: "#6b63b8",
        cScalePeer4: "#9c7a38",
        cScalePeer5: "#a85673",
        cScalePeer6: "#4e6985",
        cScalePeer7: "#3b8766",
        cScaleInv0: accent,
        cScaleInv1: "#3b72a8",
        cScaleInv2: "#2e8480",
        cScaleInv3: "#6b63b8",
        cScaleInv4: "#9c7a38",
        cScaleInv5: "#a85673",
        cScaleInv6: "#4e6985",
        cScaleInv7: "#3b8766",
      }
    : {
        cScale0: accent,
        cScale1: "#e0ecff",
        cScale2: "#dff4f0",
        cScale3: "#ede9fe",
        cScale4: "#fef3dc",
        cScale5: "#fce7ec",
        cScale6: "#e8eef5",
        cScale7: "#e6f4ea",
        cScaleLabel0: accentInk,
        cScaleLabel1: ink,
        cScaleLabel2: ink,
        cScaleLabel3: ink,
        cScaleLabel4: ink,
        cScaleLabel5: ink,
        cScaleLabel6: ink,
        cScaleLabel7: ink,
        cScalePeer0: accent,
        cScalePeer1: "#93b8f3",
        cScalePeer2: "#85cfc1",
        cScalePeer3: "#b7a8f5",
        cScalePeer4: "#e7c076",
        cScalePeer5: "#eba4b6",
        cScalePeer6: "#aebfd2",
        cScalePeer7: "#8ec8a3",
        cScaleInv0: accent,
        cScaleInv1: "#93b8f3",
        cScaleInv2: "#85cfc1",
        cScaleInv3: "#b7a8f5",
        cScaleInv4: "#e7c076",
        cScaleInv5: "#eba4b6",
        cScaleInv6: "#aebfd2",
        cScaleInv7: "#8ec8a3",
      };

  return {
    startOnLoad: false,
    theme: "base",
    securityLevel: "strict",
    fontFamily,
    themeVariables: {
      darkMode: effectiveDark,
      background: "transparent",
      fontFamily,
      primaryColor: surface,
      primaryTextColor: ink,
      primaryBorderColor: border,
      secondaryColor: surfaceMuted,
      secondaryTextColor: ink,
      secondaryBorderColor: border,
      tertiaryColor: surfaceMuted,
      tertiaryTextColor: ink,
      tertiaryBorderColor: border,
      lineColor: border,
      textColor: ink,
      mainBkg: surface,
      nodeBkg: surface,
      nodeBorder: border,
      nodeTextColor: ink,
      clusterBkg: surfaceMuted,
      clusterBorder: border,
      titleColor: ink,
      edgeLabelBackground: surface,
      actorBkg: surface,
      actorBorder: border,
      actorTextColor: ink,
      activationBorderColor: accent,
      noteBkgColor: surfaceMuted,
      noteTextColor: ink,
      noteBorderColor: accent,
      ...mindmapScale,
    },
  };
}

function parseSvgIntrinsicSize(svgMarkup) {
  if (!svgMarkup) return null;
  const viewBoxMatch = svgMarkup.match(
    /viewBox=["']\s*[-\d.]+\s+[-\d.]+\s+([\d.]+)\s+([\d.]+)\s*["']/i,
  );
  if (viewBoxMatch) {
    const w = Number(viewBoxMatch[1]);
    const h = Number(viewBoxMatch[2]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: w, height: h };
    }
  }
  const widthMatch = svgMarkup.match(/\bwidth=["']([\d.]+)(?:px)?["']/i);
  const heightMatch = svgMarkup.match(/\bheight=["']([\d.]+)(?:px)?["']/i);
  if (widthMatch && heightMatch) {
    const w = Number(widthMatch[1]);
    const h = Number(heightMatch[1]);
    if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) {
      return { width: w, height: h };
    }
  }
  return null;
}

function computeFittedDimensions(
  intrinsic,
  containerWidth,
  maxHeight,
  maxUpscale = 1.25,
) {
  if (!intrinsic || containerWidth <= 0 || maxHeight <= 0) {
    return null;
  }
  const scaleW = containerWidth / intrinsic.width;
  const scaleH = maxHeight / intrinsic.height;
  const scale = Math.min(scaleW, scaleH, maxUpscale);
  return {
    width: Math.max(1, Math.round(intrinsic.width * scale)),
    height: Math.max(1, Math.round(intrinsic.height * scale)),
  };
}

const MermaidDiagram = ({ code }) => {
  const { t } = useTranslation("agent");
  const { theme } = useTheme();
  const [zoom, setZoom] = useState(100);
  const [expandedZoom, setExpandedZoom] = useState(100);
  const [activeTab, setActiveTab] = useState("diagram");
  const [svg, setSvg] = useState("");
  const [error, setError] = useState(null);
  const [rendering, setRendering] = useState(true);
  const [copied, setCopied] = useState(false);
  const [isExpanded, setIsExpanded] = useState(false);
  const [themeRevision, setThemeRevision] = useState(0);
  const [inlineSize, setInlineSize] = useState({
    width: 0,
    viewportHeight: 800,
  });
  const [expandedSize, setExpandedSize] = useState({
    width: 0,
    height: 0,
  });
  const [v2Scope, setV2Scope] = useState({ isV2: false, palette: null });

  const rootRef = useRef(null);
  const inlineCanvasRef = useRef(null);
  const expandedCanvasRef = useRef(null);
  const expandButtonRef = useRef(null);
  const dialogRef = useRef(null);

  const handleCopy = async () => {
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const textarea = document.createElement("textarea");
        textarea.value = code;
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand("copy");
        document.body.removeChild(textarea);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore copy error
    }
  };

  const handleDownloadSvg = () => {
    if (!svg) return;
    try {
      const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = "orbit-diagram.svg";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      // Ignore download error
    }
  };

  useEffect(() => {
    const v2Container = rootRef.current?.closest(".v2-app");
    setV2Scope({
      isV2: Boolean(v2Container),
      palette: v2Container?.getAttribute("data-v2-palette") ?? null,
    });

    if (typeof MutationObserver !== "function") return;
    const observer = new MutationObserver(() => {
      setV2Scope({
        isV2: Boolean(v2Container),
        palette: v2Container?.getAttribute("data-v2-palette") ?? null,
      });
      setThemeRevision((r) => r + 1);
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    if (v2Container) {
      observer.observe(v2Container, {
        attributes: true,
        attributeFilter: ["data-v2-palette", "class"],
      });
    }
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let isCancelled = false;

    const renderChart = async () => {
      setRendering(true);
      setError(null);
      try {
        const hostEl =
          rootRef.current?.closest(".v2-app") ?? document.documentElement;
        mermaid.initialize(buildOrbitThemeConfig(hostEl, theme === "dark"));
        const cleanedCode = sanitizeMermaidForRender(code);
        const id = `mermaid-${generateUUID().replace(/[^a-zA-Z0-9]/g, "")}`;
        const { svg: renderedSvg } = await mermaid.render(id, cleanedCode);
        if (!isCancelled) {
          setSvg(renderedSvg);
          setError(null);
        }
      } catch (err) {
        if (!isCancelled) {
          setError(err?.message || t("invalidMermaidSyntax"));
          setActiveTab("code");
        }
      } finally {
        if (!isCancelled) {
          setRendering(false);
        }
      }
    };

    renderChart();

    return () => {
      isCancelled = true;
    };
  }, [code, theme, themeRevision, t]);

  useEffect(() => {
    const updateInlineMetrics = () => {
      const el = inlineCanvasRef.current;
      const width = el ? Math.max(0, el.clientWidth - 24) : 0;
      const viewportHeight =
        typeof window !== "undefined" ? window.innerHeight || 800 : 800;
      setInlineSize((prev) =>
        prev.width === width && prev.viewportHeight === viewportHeight
          ? prev
          : { width, viewportHeight },
      );
    };
    updateInlineMetrics();

    let ro;
    if (typeof ResizeObserver === "function" && inlineCanvasRef.current) {
      ro = new ResizeObserver(updateInlineMetrics);
      ro.observe(inlineCanvasRef.current);
    }
    window.addEventListener("resize", updateInlineMetrics);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", updateInlineMetrics);
    };
  }, [activeTab, rendering]);

  useEffect(() => {
    if (!isExpanded) return;
    const updateExpandedMetrics = () => {
      const el = expandedCanvasRef.current;
      const width = el ? Math.max(0, el.clientWidth - 32) : 0;
      const height = el ? Math.max(0, el.clientHeight - 32) : 0;
      setExpandedSize((prev) =>
        prev.width === width && prev.height === height
          ? prev
          : { width, height },
      );
    };
    updateExpandedMetrics();

    let ro;
    if (typeof ResizeObserver === "function" && expandedCanvasRef.current) {
      ro = new ResizeObserver(updateExpandedMetrics);
      ro.observe(expandedCanvasRef.current);
    }
    window.addEventListener("resize", updateExpandedMetrics);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", updateExpandedMetrics);
    };
  }, [isExpanded, activeTab]);

  const closeExpanded = useCallback(() => {
    setIsExpanded(false);
  }, []);

  const trapDialogTab = useCallback((e) => {
    if (e.key !== "Tab" || !dialogRef.current) return;
    const focusables = dialogRef.current.querySelectorAll(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    );
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }, []);

  const handlePortalKeyDown = useCallback(
    (e) => {
      // Portal synthetic events still bubble through React's chat tree; isolate Escape/Tab from SmallChat.
      e.stopPropagation();
      if (e.key === "Escape") {
        e.preventDefault();
        closeExpanded();
        return;
      }
      trapDialogTab(e);
    },
    [closeExpanded, trapDialogTab],
  );

  useEffect(() => {
    if (!isExpanded) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const timer = setTimeout(() => {
      const focusable = dialogRef.current?.querySelector(
        'button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable instanceof HTMLElement) focusable.focus();
    }, 0);

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        closeExpanded();
        return;
      }
      trapDialogTab(e);
    };
    const expandTrigger = expandButtonRef.current;
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      clearTimeout(timer);
      document.body.style.overflow = originalOverflow;
      document.removeEventListener("keydown", handleKeyDown);
      if (expandTrigger?.isConnected) {
        expandTrigger.focus();
      }
    };
  }, [isExpanded, closeExpanded, trapDialogTab]);

  const intrinsic = useMemo(() => parseSvgIntrinsicSize(svg), [svg]);
  const maxInlineHeight = Math.min(
    MAX_INLINE_HEIGHT_PX,
    Math.round(inlineSize.viewportHeight * 0.55),
  );
  const inlineFitted = useMemo(
    () => computeFittedDimensions(intrinsic, inlineSize.width, maxInlineHeight),
    [intrinsic, inlineSize.width, maxInlineHeight],
  );
  const expandedFitted = useMemo(
    () =>
      computeFittedDimensions(
        intrinsic,
        expandedSize.width,
        expandedSize.height,
        2,
      ),
    [intrinsic, expandedSize.width, expandedSize.height],
  );

  const renderViewer = (expandedMode) => {
    const activeZoom = expandedMode ? expandedZoom : zoom;
    const setActiveZoom = expandedMode ? setExpandedZoom : setZoom;
    const fitted = expandedMode ? expandedFitted : inlineFitted;

    const scaledStyle = fitted
      ? {
          width: `${Math.round(fitted.width * (activeZoom / 100))}px`,
          height: `${Math.round(fitted.height * (activeZoom / 100))}px`,
        }
      : {
          width: `${activeZoom}%`,
          minWidth: `${activeZoom}%`,
        };

    return (
      <div
        className={`chat-diagram flex min-w-0 flex-col overflow-hidden rounded-xl border [border-color:var(--v2-border,var(--color-line))] [background:var(--v2-surface-solid,var(--color-surface))] shadow-xs ${
          expandedMode ? "h-full w-full" : "my-3"
        }`}
      >
        {/* Top header */}
        <div className="chat-rich-header flex items-center justify-between border-b [border-color:var(--v2-border,var(--color-line))] [background:var(--v2-surface-subtle,var(--color-surface-muted))] px-3 py-1.5 text-xs [color:var(--v2-muted,var(--color-text-muted))]">
          <div className="flex items-center gap-1" role="tablist">
            <button
              type="button"
              role="tab"
              aria-label={t("diagram")}
              aria-selected={activeTab === "diagram"}
              onClick={() => setActiveTab("diagram")}
              className={`ui-focus-ring flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTab === "diagram"
                  ? "[background:var(--v2-surface-solid,var(--color-surface))] [color:var(--v2-accent,var(--color-accent-strong))] shadow-xs"
                  : "hover:[color:var(--v2-ink,var(--color-text))]"
              }`}
            >
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("diagram")}</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-label={t("code")}
              aria-selected={activeTab === "code"}
              onClick={() => setActiveTab("code")}
              className={`ui-focus-ring flex cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                activeTab === "code"
                  ? "[background:var(--v2-surface-solid,var(--color-surface))] [color:var(--v2-accent,var(--color-accent-strong))] shadow-xs"
                  : "hover:[color:var(--v2-ink,var(--color-text))]"
              }`}
            >
              <Code className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t("code")}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="hidden font-mono text-[11px] lowercase text-[var(--v2-muted,var(--color-text-muted))] sm:inline">
              mermaid
            </span>
            <button
              type="button"
              onClick={handleCopy}
              aria-label={copied ? t("copied") : t("copyCode")}
              className="ui-focus-ring flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-[var(--color-line)] hover:text-[var(--v2-ink,var(--color-text))]"
            >
              {copied ? (
                <>
                  <Check
                    className="h-3.5 w-3.5 text-emerald-500"
                    aria-hidden="true"
                  />
                  <span className="font-medium text-emerald-500">
                    {t("copied")}
                  </span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t("copy")}</span>
                </>
              )}
            </button>
            {!rendering && !error && svg && (
              <button
                type="button"
                onClick={handleDownloadSvg}
                aria-label={t("downloadSvg")}
                title={t("downloadSvg")}
                className="ui-focus-ring flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-[var(--color-line)] hover:text-[var(--v2-ink,var(--color-text))]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">SVG</span>
              </button>
            )}
            {!expandedMode && !error ? (
              <button
                ref={expandButtonRef}
                type="button"
                onClick={() => {
                  setExpandedZoom(100);
                  setIsExpanded(true);
                }}
                aria-label={t("expandDiagram")}
                title={t("expandDiagram")}
                className="ui-focus-ring flex cursor-pointer items-center gap-1 rounded-md px-2 py-1 text-xs transition-colors hover:bg-[var(--color-line)] hover:text-[var(--v2-ink,var(--color-text))]"
              >
                <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("expand")}</span>
              </button>
            ) : expandedMode ? (
              <button
                type="button"
                onClick={closeExpanded}
                aria-label={t("closeExpandedDiagram")}
                className="ui-focus-ring inline-flex min-h-[36px] cursor-pointer items-center gap-1 rounded-md border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-surface-solid,var(--color-surface))] px-2.5 py-1 text-xs font-medium text-[var(--v2-ink,var(--color-text))]! hover:bg-[var(--color-surface-muted)]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{t("close")}</span>
              </button>
            ) : null}
          </div>
        </div>

        {activeTab === "diagram" ? (
          <div
            className={`relative flex min-w-0 flex-col ${
              expandedMode ? "min-h-0 flex-1" : ""
            }`}
          >
            <div
              ref={expandedMode ? expandedCanvasRef : inlineCanvasRef}
              data-testid={
                expandedMode
                  ? "mermaid-diagram-expanded-canvas"
                  : "mermaid-diagram-canvas"
              }
              className={`chat-diagram-canvas overflow-auto [background:var(--v2-surface-subtle,var(--color-canvas))] p-3 pb-12 ${
                expandedMode
                  ? "min-h-0 flex-1"
                  : "min-h-[140px] max-h-[min(420px,55dvh)]"
              }`}
            >
              {rendering ? (
                <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]">
                  <div className="h-3 w-3 rounded-full border-2 border-[var(--color-accent)] border-t-transparent motion-safe:animate-spin" />
                  <span>{t("renderingDiagram")}</span>
                </div>
              ) : error ? (
                <div className="flex flex-col items-center gap-1.5 text-center text-xs text-amber-600 dark:text-amber-400">
                  <AlertCircle className="h-4 w-4" aria-hidden="true" />
                  <span>{t("unableToRenderTheDiagramYouCanViewTheCode")}</span>
                </div>
              ) : (
                <div
                  style={scaledStyle}
                  className="mx-auto flex items-center justify-center [&>svg]:h-full [&>svg]:w-full"
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
              )}
            </div>
            {!rendering && !error && (
              <div className="chat-diagram-zoom absolute right-3 bottom-3 z-10 inline-flex items-center gap-0.5 rounded-xl border border-[var(--v2-border,var(--color-line))] bg-[var(--v2-glass-fill,var(--color-surface))] p-1 text-xs text-[var(--v2-ink,var(--color-text))] shadow-[var(--v2-shadow-sm,var(--shadow-xs))] backdrop-blur-md [@media(prefers-reduced-transparency:reduce)]:backdrop-blur-none [&_button]:grid [&_button]:h-7 [&_button]:min-w-7 [&_button]:cursor-pointer [&_button]:place-items-center [&_button]:rounded-lg [&_button]:px-1.5 [&_button]:font-medium [&_button:hover:not(:disabled)]:bg-[var(--color-accent-soft)] [&_button:hover:not(:disabled)]:text-[var(--v2-accent,var(--color-accent-strong))]! [&_button:disabled]:opacity-40">
                <button
                  type="button"
                  aria-label={t("zoomOutDiagram")}
                  title={t("zoomOut")}
                  disabled={activeZoom <= 50}
                  onClick={() =>
                    setActiveZoom((value) => Math.max(50, value - 25))
                  }
                >
                  <Minus size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label={t("resetDiagramZoom")}
                  title={t("fitToView")}
                  onClick={() => setActiveZoom(100)}
                >
                  {activeZoom}%
                </button>
                <button
                  type="button"
                  aria-label={t("zoomInDiagram")}
                  title={t("zoomIn")}
                  disabled={activeZoom >= 200}
                  onClick={() =>
                    setActiveZoom((value) => Math.min(200, value + 25))
                  }
                >
                  <Plus size={14} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className={expandedMode ? "min-h-0 flex-1 overflow-auto" : ""}>
            {error && (
              <div className="m-3 flex items-center gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300">
                <AlertCircle
                  className="h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>{error}</span>
              </div>
            )}
            <pre className="overflow-x-auto p-3.5 font-mono text-xs leading-relaxed text-[var(--v2-ink,var(--color-text))]">
              <code>{code}</code>
            </pre>
          </div>
        )}
      </div>
    );
  };

  const expandedModal =
    isExpanded && typeof document !== "undefined"
      ? createPortal(
          <div
            className={`${v2Scope.isV2 ? "v2-app" : ""} fixed inset-0 z-[2000] flex items-center justify-center bg-[var(--color-overlay,rgba(12,17,29,0.52))] p-3 sm:p-6`.trim()}
            data-v2-palette={v2Scope.palette ?? undefined}
            onKeyDown={handlePortalKeyDown}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                closeExpanded();
              }
            }}
          >
            <div
              ref={dialogRef}
              role="dialog"
              aria-modal="true"
              aria-label={t("expandedDiagramView")}
              className="flex h-[min(90dvh,860px)] w-[min(96vw,1200px)] min-w-0 flex-col"
            >
              {renderViewer(true)}
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <div ref={rootRef} className="min-w-0">
      {renderViewer(false)}
      {expandedModal}
    </div>
  );
};

export default MermaidDiagram;

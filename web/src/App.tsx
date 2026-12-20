import { MotionConfig, motion } from "motion/react";
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Footer, Header } from "./components/Shell";
import { TipProvider } from "./components/kit";
import { ReviewerDialog, Toasts } from "./components/ui";
import { useMotionOK } from "./hooks/motion";
import NotFoundPage from "./pages/NotFoundPage";
import OverviewPage from "./pages/OverviewPage";
import RadarPage from "./pages/RadarPage";
import { useApp } from "./state";

const GateLabPage = lazy(() => import("./pages/GateLabPage"));
const CommandPalette = lazy(() => import("./components/CommandPalette"));
const Tour = lazy(() => import("./components/Tour"));
const AuditPage = lazy(() => import("./pages/AuditPage"));
const MethodPage = lazy(() => import("./pages/MethodPage"));
// Dev-only component gallery; the constant is false in production, so Vite drops the chunk entirely.
const StyleguidePage = import.meta.env.DEV ? lazy(() => import("./pages/StyleguidePage")) : null;

/** The "scanline wipe": a 1 px signal line sweeps the content area on every section change. Never blocks input. */
function RouteWipe({ k }: { k: string }) {
  const ok = useMotionOK();
  const [run, setRun] = useState(0);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    if (ok) setRun((r) => r + 1);
  }, [k, ok]);
  if (!run) return null;
  return (
    <motion.div
      key={run}
      className="route-wipe"
      aria-hidden="true"
      initial={{ top: 56, opacity: 1 }}
      animate={{ top: "100vh", opacity: 0.2 }}
      transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
      onAnimationComplete={() => setRun(0)}
    />
  );
}

const FILTER_KEYS = ["market", "segment", "stage", "status", "demand", "conf", "min_r", "min_o", "q", "sort", "dir", "scope", "page", "view"];

/** "/" is the Overview; old radar links such as "/?market=DE" keep working by moving to "/radar". */
function Home() {
  const { search } = useLocation();
  const sp = new URLSearchParams(search);
  if (FILTER_KEYS.some((k) => sp.has(k))) return <Navigate to={{ pathname: "/radar", search }} replace />;
  return <OverviewPage />;
}

function PageSkeleton() {
  return (
    <div className="page" aria-busy="true">
      <div className="skeleton" style={{ width: 220, height: 22, marginBottom: 16 }} />
      <div className="skeleton-block" style={{ height: 320 }} />
    </div>
  );
}

function section(pathname: string): string {
  if (pathname.startsWith("/records/") || pathname.startsWith("/radar")) return "radar";
  return pathname.split("/")[1] || "home";
}

export default function App() {
  const { metaError, reloadMeta } = useApp();
  const ok = useMotionOK();
  const location = useLocation();
  const [palette, setPalette] = useState(false);
  const paletteRef = useRef(false);
  useEffect(() => {
    paletteRef.current = palette;
    document.documentElement.dataset.palette = palette ? "open" : "";
  }, [palette]);
  const [tour, setTour] = useState(false);
  const [present, setPresent] = useState(false);
  const tourRef = useRef(false);
  tourRef.current = tour;
  useEffect(() => {
    document.documentElement.dataset.present = present ? "on" : "";
  }, [present]);

  useEffect(() => {
    document.documentElement.dataset.motion = ok ? "on" : "off";
  }, [ok]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        paletteRef.current = !paletteRef.current;
        document.documentElement.dataset.palette = paletteRef.current ? "open" : "";
        setPalette(paletteRef.current);
      } else if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "p" || e.key === "P" || e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        const t = e.target as HTMLElement;
        const typing = ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName) || t.isContentEditable || ["slider", "combobox", "option", "listbox"].includes(t.getAttribute("role") ?? "");
        if (typing || paletteRef.current) return;
        if (e.key === "p" || e.key === "P") {
          setPresent((v) => !v);
        } else if (document.documentElement.dataset.present === "on" && !tourRef.current && e.key === "ArrowRight") {
          // in Present mode the arrow keys step through the seven tour stops
          e.preventDefault();
          setTour(true);
        }
      } else if (e.key === "Escape" && paletteRef.current) {
        // closes the palette even before its own dialog listeners are attached
        paletteRef.current = false;
        setPalette(false);
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  const key = section(location.pathname);
  return (
    <MotionConfig reducedMotion={ok ? "never" : "always"} transition={ok ? undefined : { duration: 0 }}>
      <TipProvider>
      <div className="app">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Header onPalette={() => setPalette(true)} onTour={() => setTour(true)} present={present} onPresent={() => setPresent((v) => !v)} />
        {metaError && (
          <div className="page" style={{ paddingBottom: 0 }}>
            <div className="banner error" role="alert">
              {metaError}{" "}
              <button type="button" className="linklike" onClick={reloadMeta}>
                Retry
              </button>
            </div>
          </div>
        )}
        {(() => {
          const routes = (
            <Suspense fallback={<PageSkeleton />}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/radar" element={<RadarPage />} />
                <Route path="/records/:id" element={<RadarPage />} />
                <Route path="/gate-lab" element={<GateLabPage />} />
                <Route path="/method" element={<MethodPage />} />
                <Route path="/audit" element={<AuditPage />} />
                {StyleguidePage && <Route path="/styleguide" element={<StyleguidePage />} />}
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          );
          // The radar hosts the fixed record drawer, so it fades without a transform (a transform would re-anchor the drawer).
          return (
            <motion.main
              id="main"
              key={key}
              initial={ok ? { opacity: 0, ...(key === "radar" ? {} : { y: 8 }) } : false}
              animate={key === "radar" ? { opacity: 1 } : { opacity: 1, y: 0 }}
              transition={{ duration: 0.28, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {routes}
            </motion.main>
          );
        })()}
        <Footer />
        <ReviewerDialog />
        <Toasts />
        <Suspense fallback={null}>
          {palette && <CommandPalette onClose={() => setPalette(false)} onTour={() => setTour(true)} />}
          {tour && <Tour onClose={() => setTour(false)} />}
        </Suspense>
        <RouteWipe k={key} />
      </div>
      </TipProvider>
    </MotionConfig>
  );
}

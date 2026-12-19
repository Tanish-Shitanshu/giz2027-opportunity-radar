import { MotionConfig, motion } from "motion/react";
import { Suspense, lazy, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import CommandPalette from "./components/CommandPalette";
import { Footer, Header } from "./components/Shell";
import Tour from "./components/Tour";
import { ReviewerDialog, Toasts } from "./components/ui";
import { useMotionOK } from "./hooks/motion";
import AuditPage from "./pages/AuditPage";
import NotFoundPage from "./pages/NotFoundPage";
import OverviewPage from "./pages/OverviewPage";
import RadarPage from "./pages/RadarPage";
import { useApp } from "./state";

const GateLabPage = lazy(() => import("./pages/GateLabPage"));
const MethodPage = lazy(() => import("./pages/MethodPage"));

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
  const [tour, setTour] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.motion = ok ? "on" : "off";
  }, [ok]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const key = section(location.pathname);
  return (
    <MotionConfig reducedMotion={ok ? "never" : "always"} transition={ok ? undefined : { duration: 0 }}>
      <div className="app">
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Header onPalette={() => setPalette(true)} onTour={() => setTour(true)} />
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
                <Route path="*" element={<NotFoundPage />} />
              </Routes>
            </Suspense>
          );
          // The radar hosts the fixed record drawer, so it fades without a transform (a transform would re-anchor the drawer).
          return (
            <motion.main
              id="main"
              key={key}
              initial={ok ? { opacity: 0, ...(key === "radar" ? {} : { y: 6 }) } : false}
              animate={key === "radar" ? { opacity: 1 } : { opacity: 1, y: 0 }}
              transition={{ duration: 0.18, ease: "easeOut" }}
            >
              {routes}
            </motion.main>
          );
        })()}
        <Footer />
        <ReviewerDialog />
        <Toasts />
        {palette && <CommandPalette onClose={() => setPalette(false)} />}
        {tour && <Tour onClose={() => setTour(false)} />}
      </div>
    </MotionConfig>
  );
}

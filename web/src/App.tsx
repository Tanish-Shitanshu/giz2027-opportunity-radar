import { Route, Routes } from "react-router-dom";
import { Header, ReviewerDialog, Toasts } from "./components/ui";
import AuditPage from "./pages/AuditPage";
import GateLabPage from "./pages/GateLabPage";
import MethodPage from "./pages/MethodPage";
import NotFoundPage from "./pages/NotFoundPage";
import RadarPage from "./pages/RadarPage";
import { useApp } from "./state";

export default function App() {
  const { metaError, reloadMeta } = useApp();
  return (
    <div className="app">
      <Header />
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
      <main>
        <Routes>
          <Route path="/" element={<RadarPage />} />
          <Route path="/records/:id" element={<RadarPage />} />
          <Route path="/gate-lab" element={<GateLabPage />} />
          <Route path="/method" element={<MethodPage />} />
          <Route path="/audit" element={<AuditPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <ReviewerDialog />
      <Toasts />
    </div>
  );
}

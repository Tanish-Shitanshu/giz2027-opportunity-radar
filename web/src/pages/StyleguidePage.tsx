/* Dev-only component gallery (not in the production build). Renders every kit component in both themes. */
import { Award, Check, Download, SearchX, X } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api";
import Beeswarm from "../components/Beeswarm";
import NeedleMeter from "../components/NeedleMeter";
import { FactorBar, Gauge } from "../components/charts/Small";
import { Abbr, Button, Panel, Segmented, Select, Slider, Stat, Switch, Tip } from "../components/kit";
import { EmptyState, ErrorState } from "../components/ui";
import type { Summary } from "../types";

function Column({ theme, rows }: { theme: "console" | "drawing"; rows: Summary[] }) {
  const [seg, setSeg] = useState("");
  const [sel, setSel] = useState("");
  const [on, setOn] = useState(true);
  const [v, setV] = useState(0.3);
  const top = rows[0];
  return (
    <div data-theme={theme} className="sg-col">
      <div className="tb-no mono">{theme === "console" ? "Console · dark" : "Drawing · paper"}</div>
      <h2 className="sg-h">Buttons</h2>
      <div className="sg-row">
        <Button variant="primary">Primary</Button>
        <Button>Secondary</Button>
        <Button variant="ghost">Ghost</Button>
        <Button variant="danger">Danger</Button>
      </div>
      <div className="sg-row">
        <Button size="s">
          <Download size={13} aria-hidden="true" /> Small
        </Button>
        <Button size="l" variant="primary">
          Large
        </Button>
        <Button loading>Loading</Button>
        <Button disabled>Disabled</Button>
      </div>
      <h2 className="sg-h">Inputs</h2>
      <div className="sg-row">
        <Segmented id={`sg-${theme}`} label="Market" value={seg} onChange={setSeg} items={[{ value: "", label: "All", count: 50 }, { value: "DE", label: "DE", count: 25 }, { value: "IN", label: "IN", count: 25 }]} />
        <Select label="Segment" value={sel} onChange={setSel} allLabel="All segments" options={[{ value: "a", label: "Bridges & tunnels", count: 9 }, { value: "b", label: "Water & wastewater", count: 16 }]} />
      </div>
      <div className="sg-row">
        <Switch label="Show all candidates" checked={on} onChange={setOn} />
      </div>
      <Slider label="timing" value={v} min={0.05} max={0.6} step={0.01} onChange={setV} />
      <div className="sg-row">
        <span className="fchip">
          Market DE <X size={12} aria-hidden="true" />
        </span>
        <span className="tag fact">fact</span>
        <span className="tag model">model</span>
        <span className="tag rule">rule</span>
        <span className="tag reject">reject</span>
        <span className="mk DE">DE</span>
        <span className="mk IN">IN</span>
        <span className="stage-badge">
          <Award size={12} aria-hidden="true" /> Contract award
        </span>
        <Tip content="Definition and a source line" source="source line">
          <Abbr k="R" />
        </Tip>
      </div>
      <h2 className="sg-h">Panels</h2>
      <Panel title="Plain sheet" label="01" meta="meta">
        Body
      </Panel>
      <Panel title="Source facts · verified" kind="fact">
        Solid green: verified against the source.
      </Panel>
      <Panel title="Assessment · model" kind="model">
        Dashed amber with a hatched header: model output.
      </Panel>
      <Panel title="Derived by rules" kind="rule">
        Teal: deterministic rule.
      </Panel>
      <h2 className="sg-h">Data</h2>
      {top && (
        <>
          <div className="kpi-band" style={{ gridTemplateColumns: "1fr 1fr" }}>
            <Stat id={`sg-a-${theme}`} value={top.opportunity?.toFixed(1) ?? "-"} label="opportunity of the top record" hint={top.id} proof="dossier" />
            <Stat id={`sg-b-${theme}`} value={`${rows.length}`} label="records" hint="from /api/records" />
          </div>
          <FactorBar label="category witness" value={0.6} kind="fact" />
          <FactorBar label="semantic witness (AI)" value={0.4} kind="model" />
          <div className="sg-row">
            <Gauge value={top.opportunity ?? 0} label="Opportunity" size={140} />
            <NeedleMeter value={97.8} threshold={90} label="Fuzzy" display="97.8%" />
          </div>
          <Beeswarm rows={rows} market="IN" height={64} />
        </>
      )}
      <h2 className="sg-h">States</h2>
      <div className="sheet">
        <EmptyState icon={<SearchX size={28} aria-hidden="true" />} title="No records match these filters." body="Try a lower minimum score." action={<Button variant="primary">Clear filters</Button>} />
      </div>
      <ErrorState message="The radar API is not reachable." onRetry={() => undefined} />
      <div className="sheet" style={{ padding: 14 }}>
        <div className="skeleton" style={{ width: "70%", marginBottom: 8 }} />
        <div className="skeleton" style={{ width: "50%" }} />
      </div>
      <div className="sg-row">
        <span className="saved-tick">
          <Check size={14} aria-hidden="true" />
        </span>
        <kbd>Ctrl K</kbd>
      </div>
    </div>
  );
}

export default function StyleguidePage() {
  const [rows, setRows] = useState<Summary[]>([]);
  useEffect(() => {
    api<{ items: Summary[] }>("/api/records").then((d) => setRows(d.items)).catch(() => setRows([]));
  }, []);
  return (
    <div className="page wide" data-testid="styleguide">
      <div className="titleblock">
        <div className="tb-main">
          <div className="tb-no mono">00 / STYLEGUIDE · dev only</div>
          <h1 className="tb-title">Component kit</h1>
          <p className="tb-purpose">Every component in both themes. This route is excluded from the production build.</p>
        </div>
      </div>
      <div className="sg-grid">
        <Column theme="console" rows={rows} />
        <Column theme="drawing" rows={rows} />
      </div>
    </div>
  );
}

import * as RDialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { FileText, LayoutDashboard, Moon, Pause, Play, Search, ShieldCheck, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { score } from "../format";
import { useApp } from "../state";
import type { Summary } from "../types";

const PAGES = [
  { no: "01", title: "Overview", sub: "Radar scope, headline numbers, pipeline", to: "/" },
  { no: "02", title: "Radar", sub: "Table, scope and market comparison of the 50 records", to: "/radar" },
  { no: "04", title: "Gate Lab", sub: "Attack a quote and watch the citation gate", to: "/gate-lab" },
  { no: "05", title: "Method", sub: "Formulas, playgrounds, v1.0.0 vs v1.1.0, robustness", to: "/method" },
  { no: "06", title: "Data & audit", sub: "Sources, pipeline, rejections, privacy, audit log", to: "/audit" },
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** cmdk command palette: pages, records and actions, keyboard first. */
export default function CommandPalette({ onClose, onTour }: { onClose: () => void; onTour?: () => void }) {
  const navigate = useNavigate();
  const { theme, setTheme, reduceMotion, setReduceMotion } = useApp();
  const [records, setRecords] = useState<Summary[]>([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    api<{ items: Summary[] }>("/api/records")
      .then((d) => setRecords(d.items))
      .catch(() => setRecords([]));
  }, []);

  const go = (to: string, record = false) => {
    onClose();
    navigate(to, record ? { state: { fromList: true } } : undefined);
  };
  const act = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <RDialog.Root open onOpenChange={(o) => !o && onClose()}>
      <RDialog.Portal>
        <RDialog.Overlay className="palette-scrim" />
        <RDialog.Content className="palette" aria-label="Command palette" aria-describedby={undefined}>
          <RDialog.Title className="sr-only">Command palette</RDialog.Title>
          <Command label="Command palette" filter={(value, search) => (fold(value).includes(fold(search)) ? 1 : fold(search).split(/\s+/).every((t) => fold(value).includes(t)) ? 0.5 : 0)} loop>
            <div className="palette-input">
              <Search size={16} aria-hidden="true" />
              <Command.Input value={q} onValueChange={setQ} placeholder="Search records by title, buyer or id, jump to a page, or run an action" aria-label="Search records and pages" />
              <kbd>Esc</kbd>
            </div>
            <Command.List className="palette-list">
              <Command.Empty className="palette-empty">No record, page or action matches “{q}”.</Command.Empty>
              <Command.Group heading="Pages">
                {PAGES.map((p) => (
                  <Command.Item key={p.to} value={`page ${p.title} ${p.sub}`} onSelect={() => go(p.to)} className="palette-item">
                    <LayoutDashboard size={16} aria-hidden="true" />
                    <span className="pi-text">
                      <span className="t">
                        <span className="mono muted">{p.no}</span> {p.title}
                      </span>
                      <span className="sub">{p.sub}</span>
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Records">
                {(q ? records : records.slice(0, 6)).map((r) => (
                  <Command.Item key={r.id} value={`${r.id} ${r.title_original} ${r.title_en ?? ""} ${r.buyer ?? ""} ${r.winners.join(" ")} ${r.segment ?? ""}`} onSelect={() => go(`/records/${encodeURIComponent(r.id)}`, true)} className="palette-item">
                    <FileText size={16} aria-hidden="true" />
                    <span className="pi-text">
                      <span className="t">{r.title_original}</span>
                      <span className="sub">
                        {r.id} · {r.buyer ?? "buyer not published"} · O {score(r.opportunity)}
                      </span>
                    </span>
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Actions">
                <Command.Item value="action switch theme drawing console light dark" onSelect={() => act(() => setTheme(theme === "console" ? "drawing" : "console"))} className="palette-item">
                  {theme === "console" ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
                  <span className="pi-text">
                    <span className="t">Switch to the {theme === "console" ? "Drawing" : "Console"} theme</span>
                  </span>
                </Command.Item>
                <Command.Item value="action reduce motion animation" onSelect={() => act(() => setReduceMotion(!reduceMotion))} className="palette-item">
                  <Pause size={16} aria-hidden="true" />
                  <span className="pi-text">
                    <span className="t">{reduceMotion ? "Allow motion" : "Reduce motion"}</span>
                  </span>
                </Command.Item>
                {onTour && (
                  <Command.Item value="action start guided tour demo" onSelect={() => act(onTour)} className="palette-item">
                    <Play size={16} aria-hidden="true" />
                    <span className="pi-text">
                      <span className="t">Start the guided tour</span>
                    </span>
                  </Command.Item>
                )}
                <Command.Item value="action run all attacks arena gate lab" onSelect={() => go(`/gate-lab?record=${encodeURIComponent(records[0]?.id ?? "")}`)} className="palette-item">
                  <ShieldCheck size={16} aria-hidden="true" />
                  <span className="pi-text">
                    <span className="t">Open the attack arena on the top record</span>
                  </span>
                </Command.Item>
              </Command.Group>
            </Command.List>
            <div className="palette-foot">
              <span>
                <kbd>↑</kbd> <kbd>↓</kbd> move
              </span>
              <span>
                <kbd>Enter</kbd> open
              </span>
              <span>
                <kbd>Esc</kbd> close
              </span>
            </div>
          </Command>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

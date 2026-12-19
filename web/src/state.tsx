import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import type { Meta } from "./types";

interface Toast {
  id: number;
  message: string;
  tone?: "error";
  actionLabel?: string;
  onAction?: () => void;
}

interface AppState {
  meta: Meta | null;
  metaError: string | null;
  reloadMeta: () => void;
  reviewer: string;
  setReviewer: (name: string) => void;
  askReviewer: boolean;
  openReviewerDialog: () => void;
  closeReviewerDialog: () => void;
  toast: (t: Omit<Toast, "id">, ms?: number) => void;
  toasts: Toast[];
  dismiss: (id: number) => void;
}

const Ctx = createContext<AppState | null>(null);
const KEY = "radar.reviewer";

function readReviewer(): string {
  try {
    return window.localStorage.getItem(KEY) || "";
  } catch {
    return "";
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [reviewer, setReviewerState] = useState<string>(readReviewer);
  const [askReviewer, setAskReviewer] = useState<boolean>(() => readReviewer() === "");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const reloadMeta = useCallback(() => {
    setMetaError(null);
    api<Meta>("/api/meta").then(setMeta).catch((e: Error) => setMetaError(e.message));
  }, []);
  useEffect(reloadMeta, [reloadMeta]);

  const setReviewer = useCallback((name: string) => {
    setReviewerState(name);
    try {
      window.localStorage.setItem(KEY, name);
    } catch {
      /* storage unavailable: keep the name for this session only */
    }
  }, []);

  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), []);
  const toast = useCallback(
    (t: Omit<Toast, "id">, ms = 5000) => {
      const id = ++seq.current;
      setToasts((ts) => [...ts.slice(-2), { ...t, id }]);
      window.setTimeout(() => dismiss(id), ms);
    },
    [dismiss],
  );

  const value = useMemo<AppState>(
    () => ({
      meta,
      metaError,
      reloadMeta,
      reviewer,
      setReviewer,
      askReviewer,
      openReviewerDialog: () => setAskReviewer(true),
      closeReviewerDialog: () => setAskReviewer(false),
      toast,
      toasts,
      dismiss,
    }),
    [meta, metaError, reloadMeta, reviewer, setReviewer, askReviewer, toast, toasts, dismiss],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp outside AppProvider");
  return v;
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} · Global Business Opportunity Radar`;
  }, [title]);
}

export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

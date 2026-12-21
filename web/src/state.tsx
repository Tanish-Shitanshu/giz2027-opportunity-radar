import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "./api";
import type { Meta, Overview } from "./types";

interface Toast {
  id: number;
  message: string;
  tone?: "error";
  actionLabel?: string;
  onAction?: () => void;
}

interface AppState {
  meta: Meta | null;
  overview: Overview | null;
  reduceMotion: boolean;
  setReduceMotion: (v: boolean) => void;
  theme: Theme;
  setTheme: (t: Theme) => void;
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
const MOTION_KEY = "radar.reduceMotion";
const THEME_KEY = "radar.theme";
export type Theme = "console" | "drawing";

function readTheme(): Theme {
  try {
    return window.localStorage.getItem(THEME_KEY) === "drawing" ? "drawing" : "console";
  } catch {
    return "console";
  }
}

function readMotion(): boolean {
  try {
    return window.localStorage.getItem(MOTION_KEY) === "1";
  } catch {
    return false;
  }
}

/** Reviewer used when none is saved. Empty locally (the first visit asks for a name); the hosted demo build sets
 * VITE_DEFAULT_REVIEWER (e.g. "Visitor") so visitors never meet a blocking dialog and can change it from the header. */
const DEFAULT_REVIEWER = (import.meta.env.VITE_DEFAULT_REVIEWER ?? "").trim();

function readReviewer(): string {
  try {
    return window.localStorage.getItem(KEY) || DEFAULT_REVIEWER;
  } catch {
    return DEFAULT_REVIEWER;
  }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [reduceMotion, setReduceMotionState] = useState<boolean>(readMotion);
  const [theme, setThemeState] = useState<Theme>(readTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    try {
      window.localStorage.setItem(THEME_KEY, t);
    } catch {
      /* storage unavailable: the theme still applies for this session */
    }
  }, []);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [reviewer, setReviewerState] = useState<string>(readReviewer);
  const [askReviewer, setAskReviewer] = useState<boolean>(() => readReviewer() === "");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);

  const reloadMeta = useCallback(() => {
    setMetaError(null);
    api<Meta>("/api/meta").then(setMeta).catch((e: Error) => setMetaError(e.message));
    api<Overview>("/api/overview").then(setOverview).catch(() => setOverview(null));
  }, []);

  const setReduceMotion = useCallback((v: boolean) => {
    setReduceMotionState(v);
    try {
      window.localStorage.setItem(MOTION_KEY, v ? "1" : "0");
    } catch {
      /* storage unavailable: the toggle still applies for this session */
    }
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
      overview,
      reduceMotion,
      setReduceMotion,
      theme,
      setTheme,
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
    [meta, overview, reduceMotion, setReduceMotion, theme, setTheme, metaError, reloadMeta, reviewer, setReviewer, askReviewer, toast, toasts, dismiss],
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

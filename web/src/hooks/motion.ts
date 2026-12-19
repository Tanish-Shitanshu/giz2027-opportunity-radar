import { useEffect, useState } from "react";
import { useApp } from "../state";

const QUERY = "(prefers-reduced-motion: reduce)";

function systemReduces(): boolean {
  try {
    return window.matchMedia(QUERY).matches;
  } catch {
    return false;
  }
}

export function useSystemReducedMotion(): boolean {
  const [reduce, setReduce] = useState(systemReduces);
  useEffect(() => {
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia(QUERY);
    } catch {
      return;
    }
    const on = () => setReduce(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return reduce;
}

/** True when animation is allowed: neither the operating system nor the header toggle asks for reduced motion. */
export function useMotionOK(): boolean {
  const system = useSystemReducedMotion();
  const { reduceMotion } = useApp();
  return !system && !reduceMotion;
}

/** Fires once when the element first scrolls into view (or immediately where IntersectionObserver is missing). */
export function useSeen<T extends Element>(ref: React.RefObject<T>, margin = "0px 0px -10% 0px"): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || seen) return;
    if (typeof IntersectionObserver === "undefined") {
      setSeen(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setSeen(true);
          io.disconnect();
        }
      },
      { rootMargin: margin },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [ref, seen, margin]);
  return seen;
}

/** Whether the element is currently on screen and the tab is visible (used to pause the radar sweep). */
export function useOnScreen<T extends Element>(ref: React.RefObject<T>): boolean {
  const [visible, setVisible] = useState(true);
  const [tabVisible, setTabVisible] = useState(() => (typeof document === "undefined" ? true : !document.hidden));
  useEffect(() => {
    const onVis = () => setTabVisible(!document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => setVisible(entries.some((e) => e.isIntersecting)));
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible && tabVisible;
}

/** Plays a story animation only once per browser session per key. */
export function playOnce(key: string): boolean {
  try {
    const k = `radar.played.${key}`;
    if (window.sessionStorage.getItem(k)) return false;
    window.sessionStorage.setItem(k, "1");
    return true;
  } catch {
    return true;
  }
}

export function useElementWidth<T extends Element>(ref: React.RefObject<T>, fallback = 600): number {
  const [w, setW] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(el.getBoundingClientRect().width || fallback);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width;
      if (width) setW(width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, fallback]);
  return w;
}

import { useEffect, useState } from "react";

const KEY = "radar.intro";

/** Decides once per session: only when the session started on the Overview and motion is allowed. */
export function shouldPlayIntro(motionOK: boolean): boolean {
  if (!motionOK) return false;
  try {
    if (window.sessionStorage.getItem(KEY)) return false;
    window.sessionStorage.setItem(KEY, "1");
  } catch {
    return false;
  }
  return (window as unknown as { __radarFirstPath?: string }).__radarFirstPath === "/";
}

/** First-load intro: the blueprint grid draws in from the centre, then lifts to reveal the page (under 2.5 s in total). */
export default function Intro({ onDone }: { onDone: () => void }) {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const finish = () => onDone();
    const t1 = window.setTimeout(() => setLeaving(true), 750);
    const t2 = window.setTimeout(finish, 1150);
    const skip = () => finish();
    window.addEventListener("keydown", skip, { once: true });
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.removeEventListener("keydown", skip);
    };
  }, [onDone]);
  return (
    <div className={`intro ${leaving ? "leaving" : ""}`} data-testid="intro" onClick={onDone} role="presentation">
      <div className="intro-grid" aria-hidden="true" />
      <div className="intro-mark" aria-hidden="true">
        01 / SCAN
      </div>
      <button
        type="button"
        className="intro-skip"
        onClick={(e) => {
          e.stopPropagation();
          onDone();
        }}
      >
        Skip intro
      </button>
    </div>
  );
}

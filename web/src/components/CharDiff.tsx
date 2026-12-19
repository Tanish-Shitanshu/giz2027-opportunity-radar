export type Op = { t: "same" | "del" | "ins" | "sub"; a: string; b: string };

/** Character diff of `a` (source window) against `b` (quote under test): common prefix/suffix, then LCS on the middle. */
export function charDiff(a: string, b: string): Op[] {
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  const am = a.slice(p, a.length - s);
  const bm = b.slice(p, b.length - s);
  const ops: Op[] = [];
  if (p) ops.push({ t: "same", a: a.slice(0, p), b: a.slice(0, p) });
  if (am.length * bm.length > 400_000) {
    if (am) ops.push({ t: "del", a: am, b: "" });
    if (bm) ops.push({ t: "ins", a: "", b: bm });
  } else if (am || bm) {
    const n = am.length;
    const m = bm.length;
    const dp = new Uint16Array((n + 1) * (m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        dp[i * (m + 1) + j] = am[i] === bm[j] ? dp[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(dp[(i + 1) * (m + 1) + j], dp[i * (m + 1) + j + 1]);
    let i = 0;
    let j = 0;
    const push = (t: Op["t"], ca: string, cb: string) => {
      const last = ops[ops.length - 1];
      if (last && last.t === t) {
        last.a += ca;
        last.b += cb;
      } else ops.push({ t, a: ca, b: cb });
    };
    while (i < n || j < m) {
      if (i < n && j < m && am[i] === bm[j]) {
        push("same", am[i], bm[j]);
        i++;
        j++;
      } else if (j < m && (i === n || dp[i * (m + 1) + j + 1] >= dp[(i + 1) * (m + 1) + j])) {
        push("ins", "", bm[j]);
        j++;
      } else {
        push("del", am[i], "");
        i++;
      }
    }
  }
  if (s) ops.push({ t: "same", a: a.slice(a.length - s), b: a.slice(a.length - s) });
  // a deletion directly followed by an insertion of the same length reads as a substitution
  const out: Op[] = [];
  for (let k = 0; k < ops.length; k++) {
    const o = ops[k];
    const nx = ops[k + 1];
    if (o.t === "del" && nx?.t === "ins" && o.a.length === nx.b.length) {
      out.push({ t: "sub", a: o.a, b: nx.b });
      k++;
    } else if (o.t === "ins" && nx?.t === "del" && o.b.length === nx.a.length) {
      out.push({ t: "sub", a: nx.a, b: o.b });
      k++;
    } else out.push(o);
  }
  return out;
}

function clip(text: string, side: "start" | "end" | "both", keep = 36): string {
  if (text.length <= keep * 2) return text;
  if (side === "start") return "…" + text.slice(-keep);
  if (side === "end") return text.slice(0, keep) + "…";
  return text.slice(0, keep) + " … " + text.slice(-keep);
}

/** Two mono rows: the source window and the quote, with every differing character boxed. */
export default function CharDiff({ source, quote, range }: { source: string; quote: string; range?: string }) {
  const ops = charDiff(source, quote);
  const changed = ops.reduce((n, o) => n + (o.t === "sub" || o.t === "ins" ? o.b.length : 0), 0);
  const removed = ops.reduce((n, o) => n + (o.t === "del" ? o.a.length : 0), 0);
  const view = ops.map((o, i) => (o.t === "same" ? { ...o, a: clip(o.a, i === 0 ? "start" : i === ops.length - 1 ? "end" : "both"), b: "" } : o));
  return (
    <div className="chardiff" data-testid="chardiff" data-changed={changed} data-removed={removed} data-tour="chardiff">
      <div className="cd-row">
        <span className="cd-label">source{range ? ` ${range}` : ""}</span>
        <span>
          {view.map((o, i) =>
            o.t === "same" ? (
              <span key={i} className="same">
                {o.a}
              </span>
            ) : o.a ? (
              <span key={i} className={o.t === "sub" ? "cd-src" : "cd-del"}>
                {o.a}
              </span>
            ) : null,
          )}
        </span>
      </div>
      <div className="cd-row">
        <span className="cd-label">quote</span>
        <span>
          {view.map((o, i) =>
            o.t === "same" ? (
              <span key={i} className="same">
                {o.a}
              </span>
            ) : o.b ? (
              <span key={i} className={o.t === "sub" ? "cd-sub" : "cd-ins"} data-diff="changed">
                {o.b}
              </span>
            ) : (
              <span key={i} className="cd-del" title="missing from the quote">
                {"∅"}
              </span>
            ),
          )}
        </span>
      </div>
      <div className="help" style={{ marginTop: 4 }}>
        {changed === 0 && removed === 0 ? "Identical to the source window." : `${changed} character${changed === 1 ? "" : "s"} changed or added, ${removed} removed against the source window.`}
      </div>
    </div>
  );
}

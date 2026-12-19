import katex from "katex";
import "katex/dist/katex.min.css";
import { useMemo } from "react";

/** KaTeX display formula; loaded lazily so the maths renderer stays out of the first bundle. */
export default function Tex({ expr }: { expr: string }) {
  const html = useMemo(() => katex.renderToString(expr, { displayMode: true, throwOnError: false }), [expr]);
  return <div dangerouslySetInnerHTML={{ __html: html }} />;
}

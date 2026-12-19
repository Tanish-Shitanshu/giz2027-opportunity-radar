import { Link, useLocation } from "react-router-dom";
import { useTitle } from "../state";

function RoadClosed() {
  return (
    <svg viewBox="0 0 320 260" width="320" height="260" role="img" aria-label="Line drawing of a road-closure barrier with a no-entry sign">
      <g fill="none" stroke="var(--t1)" strokeWidth="2" strokeLinejoin="round">
        {/* ground and dimension line */}
        <path d="M10 236h300" />
        <path d="M40 250h240M40 244v12M280 244v12" stroke="var(--t3)" strokeWidth="1" />
        <text x="160" y="258" textAnchor="middle" fontFamily="IBM Plex Mono, monospace" fontSize="10" fill="var(--t3)" stroke="none">
          route not on the plan
        </text>
        {/* sign post */}
        <path d="M160 82v154" />
        <circle cx="160" cy="58" r="40" fill="var(--s1)" />
        <circle cx="160" cy="58" r="33" stroke="var(--reject)" strokeWidth="6" />
        <path d="M140 58h40" stroke="var(--reject)" strokeWidth="9" strokeLinecap="butt" />
        {/* barrier boards */}
        <path d="M54 150h212v26H54z" fill="var(--s1)" />
        <clipPath id="board-1">
          <path d="M54 150h212v26H54z" />
        </clipPath>
        <g clipPath="url(#board-1)" stroke="none" fill="var(--signal)">
          {Array.from({ length: 12 }).map((_, i) => (
            <path key={i} d={`M${40 + i * 24} 176l14-26h12l-14 26z`} />
          ))}
        </g>
        <path d="M54 150h212v26H54z" />
        <path d="M74 188h172v20H74z" fill="var(--s1)" />
        <clipPath id="board-2">
          <path d="M74 188h172v20H74z" />
        </clipPath>
        <g clipPath="url(#board-2)" stroke="none" fill="var(--signal)">
          {Array.from({ length: 10 }).map((_, i) => (
            <path key={i} d={`M${60 + i * 24} 208l10-20h12l-10 20z`} />
          ))}
        </g>
        <path d="M74 188h172v20H74z" />
        {/* legs */}
        <path d="M70 176l-14 60M86 176l14 60M234 176l-14 60M250 176l14 60" />
        {/* lamps */}
        <rect x="60" y="134" width="16" height="16" rx="2" fill="var(--signal)" />
        <rect x="244" y="134" width="16" height="16" rx="2" fill="var(--signal)" />
      </g>
    </svg>
  );
}

export default function NotFoundPage() {
  useTitle("Page not found");
  const { pathname } = useLocation();
  return (
    <div className="page">
      <div className="notfound">
        <RoadClosed />
        <div>
          <div className="tb-no mono">404 / OFF PLAN</div>
          <div className="code">{pathname}</div>
          <h1>This page isn't on the plan.</h1>
          <p className="help">The address may be mistyped, or the record id may not be in this dataset.</p>
          <div className="actions">
            <Link className="btn primary" to="/">
              Go to the Overview
            </Link>
            <Link className="btn" to="/radar">
              Open the radar
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}

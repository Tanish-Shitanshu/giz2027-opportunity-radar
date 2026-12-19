import { Link, useLocation } from "react-router-dom";
import { useTitle } from "../state";

export default function NotFoundPage() {
  useTitle("Page not found");
  const { pathname } = useLocation();
  return (
    <div className="page">
      <div className="notfound">
        <div className="code">404 · {pathname}</div>
        <h2 style={{ margin: "8px 0" }}>This page does not exist</h2>
        <p className="help">The address may be mistyped, or the record id may not be in this dataset.</p>
        <Link className="btn primary" to="/">Back to the radar</Link>
      </div>
    </div>
  );
}

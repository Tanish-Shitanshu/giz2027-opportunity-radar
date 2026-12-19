"""Build the submission ZIP from the committed tree plus explicitly listed build artifacts, with safety checks."""

from __future__ import annotations

import re
import subprocess
import zipfile
from pathlib import Path

from opportunity_radar.settings import ROOT

ZIP_NAME = "GIZ2027_Tanish_Shitanshu_ChII.zip"
TOP = ZIP_NAME.removesuffix(".zip")
MAX_BYTES = 20 * 1024 * 1024
BUILT = ["web/dist", "docs/technical_report.pdf", "docs/slides.pdf", "reports/tests"]
FORBIDDEN = re.compile(
    r"(^|/)(\.env$|_handoff/|data/raw/|node_modules/|\.venv/|__pycache__/|.*\.db$|.*\.safetensors$)"
)
ALLOWED_HIDDEN = {".gitignore", ".env.example"}
SECRET_PATTERNS = {
    "private key": re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----"),
    "anthropic or openai key": re.compile(r"\bsk-(ant-)?[A-Za-z0-9_-]{20,}"),
    "aws access key": re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
    "github token": re.compile(r"\bgh[pousr]_[A-Za-z0-9]{30,}"),
    "google api key": re.compile(r"\bAIza[0-9A-Za-z_-]{30,}"),
    "assigned key": re.compile(
        r"(?i)\b(api[_-]?key|secret|token|password)\b\s*[=:]\s*['\"]?[A-Za-z0-9_\-]{16,}"
    ),
}
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}")
PHONE = re.compile(r"(?i)\b(tel|phone|mobile|fax)\b\.?\s*[:.-]?\s*\+?\d[\d\s()/.-]{6,}\d")
SYNTHETIC_ALLOWED = (
    "tests/fixtures/synthetic/",
    "tests/unit/test_privacy.py",
    "tests/unit/test_gate.py",
    "src/opportunity_radar/redact.py",
)
TEXT_SUFFIXES = {
    ".py",
    ".md",
    ".txt",
    ".json",
    ".jsonl",
    ".csv",
    ".yaml",
    ".yml",
    ".toml",
    ".html",
    ".ts",
    ".tsx",
    ".css",
    ".js",
    ".xml",
    ".svg",
    "",
}


class PackageError(RuntimeError):
    pass


def _git(*args: str) -> str:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout


def file_list() -> list[str]:
    if _git("status", "--porcelain", "--untracked-files=no").strip():
        raise PackageError("working tree has uncommitted changes; commit first so the ZIP matches HEAD")
    files = [f for f in _git("ls-files").splitlines() if f]
    for item in BUILT:
        path = ROOT / item
        if not path.exists():
            raise PackageError(
                f"missing build artifact {item}; run 'make web', 'radar docs' and 'make test' first"
            )
        files += [
            str(p.relative_to(ROOT))
            for p in ([path] if path.is_file() else sorted(path.rglob("*")))
            if p.is_file()
        ]
    return sorted(set(files))


def scan(files: list[str]) -> list[str]:
    problems: list[str] = []
    for rel in files:
        hidden = [part for part in rel.split("/") if part.startswith(".") and part not in ALLOWED_HIDDEN]
        if FORBIDDEN.search(rel) or hidden:
            problems.append(f"forbidden path: {rel}")
            continue
        path = ROOT / rel
        if path.suffix.lower() not in TEXT_SUFFIXES or path.stat().st_size > 30_000_000:
            continue
        text = path.read_text(encoding="utf-8", errors="ignore")
        for name, pattern in SECRET_PATTERNS.items():
            if pattern.search(text):
                problems.append(f"{name} pattern in {rel}")
        if (
            rel.startswith(SYNTHETIC_ALLOWED)
            or rel.startswith("web/dist/")
            or rel.startswith("reports/tests/")
        ):
            continue
        for match in EMAIL.finditer(text):
            if not match.group(0).lower().endswith(("@example.org", "@example.com")):
                problems.append(f"email address in {rel}: {match.group(0)}")
        if PHONE.search(text):
            problems.append(f"phone number pattern in {rel}")
    return problems


def build(out_dir: Path | None = None) -> dict:
    out_dir = out_dir or ROOT / "dist"
    files = file_list()
    problems = scan(files)
    if problems:
        raise PackageError("refusing to package:\n" + "\n".join(problems[:40]))
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / ZIP_NAME
    with zipfile.ZipFile(target, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
        for rel in files:
            zf.write(ROOT / rel, f"{TOP}/{rel}")
    size = target.stat().st_size
    if size > MAX_BYTES:
        target.unlink()
        raise PackageError(f"ZIP is {size / 1e6:.1f} MB, above the 20 MB limit")
    return {
        "zip": str(target),
        "files": len(files),
        "bytes": size,
        "mb": round(size / 1e6, 2),
        "head": _git("rev-parse", "--short", "HEAD").strip(),
    }

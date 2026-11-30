"""CLI entry point: `python -m etl_py [--source=...] [--days=N] [--incremental] [--json]`.

Log lines go to stderr (streamed by the Node bridge into the ingest progress
panel); the machine-readable run summary goes to stdout when `--json` is set.
"""

from __future__ import annotations

import argparse
import json
import sys

from .pipeline import run_etl

SOURCES = ["auto", "open-meteo-cams", "cpcb", "demo-seed"]


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(prog="python -m etl_py", description="VAYU air-quality ETL")
    parser.add_argument("--source", default="auto", choices=SOURCES)
    parser.add_argument("--days", type=int, default=None, help="history window in days (max 92)")
    parser.add_argument("--incremental", action="store_true", help="only close the gap since the newest stored hour")
    parser.add_argument("--no-fallback", action="store_true", help="fail instead of falling back to DEMO DATA")
    parser.add_argument("--json", action="store_true", help="print the run summary as JSON on stdout")
    args = parser.parse_args(argv)

    def log(line: str) -> None:
        print(line, file=sys.stderr, flush=True)

    try:
        result = run_etl(
            source=args.source,
            days=args.days,
            incremental=args.incremental,
            allow_fallback=not args.no_fallback,
            log=log,
        )
    except Exception as err:  # noqa: BLE001 - surfaced to the caller verbatim
        print(f"\nETL failed: {err}", file=sys.stderr, flush=True)
        return 1

    if args.json:
        print(json.dumps(result, ensure_ascii=False), flush=True)
    else:
        print(
            f"\nDone in {(result.get('durationMs') or 0) / 1000:.1f}s\n"
            f"  extracted {result['recordsIn']}  accepted {result['accepted']}  "
            f"corrected {result['corrected']}  rejected {result['rejected']}  "
            f"duplicates {result['duplicates']}\n",
            flush=True,
        )
        for warning in result.get("warnings", [])[:8]:
            print(f"  warn: {warning}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

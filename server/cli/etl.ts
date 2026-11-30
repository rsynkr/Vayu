import "../env";
import { runIngest } from "../etl/runner";

const arg = (name: string, fallback?: string) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.split("=").slice(1).join("=") : fallback;
};

const source = (arg("source", "auto") ?? "auto") as "auto" | "open-meteo-cams" | "cpcb" | "demo-seed";
const days = Number(arg("days", "45"));
const incremental = process.argv.includes("--incremental");

console.log(`\nVAYU ETL (Python) — source=${source} days=${days}${incremental ? " incremental" : ""}\n`);

runIngest({
  source,
  days,
  incremental,
  log: (line) => console.log(line),
})
  .then((r) => {
    console.log(`\nDone in ${((r.durationMs ?? 0) / 1000).toFixed(1)}s`);
    console.log(
      `  extracted ${r.recordsIn}  accepted ${r.accepted}  corrected ${r.corrected}  rejected ${r.rejected}  duplicates ${r.duplicates}`,
    );
    for (const w of r.warnings.slice(0, 8)) console.log(`  warn: ${w}`);
    process.exit(0);
  })
  .catch((err) => {
    console.error("\nETL failed:", (err as Error).message);
    process.exit(1);
  });

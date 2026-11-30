/**
 * Tiny cross-platform Python launcher for npm scripts.
 * `node scripts/py.mjs scripts/check_etl.py` → runs the file with Python 3.
 */
import { spawn } from "node:child_process";

const [command, ...prefix] = process.env.VAYU_PYTHON
  ? [process.env.VAYU_PYTHON]
  : process.platform === "win32"
    ? ["python"]
    : ["python3"];

const child = spawn(command, [...prefix, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, PYTHONIOENCODING: "utf-8", PYTHONUTF8: "1" },
  windowsHide: true,
});

child.on("error", (err) => {
  if (err.code === "ENOENT") {
    console.error(`Python interpreter not found (tried "${command}"). Install Python 3.11+ or set VAYU_PYTHON.`);
  } else {
    console.error(err);
  }
  process.exit(1);
});

child.on("close", (code) => process.exit(code ?? 1));

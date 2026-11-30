import { spawn } from "node:child_process";
import { ROOT } from "../config";
import type { RunResult } from "./mapRun";

/**
 * Bridge to the Python ETL.
 *
 * The pipeline itself lives in `etl_py/` (stdlib only). Node owns the HTTP API
 * and the scheduler; whenever data must be ingested it runs `python -m etl_py`,
 * streams the Python log lines into the UI progress panel, and parses the
 * single JSON summary printed on stdout.
 */

export interface PythonEtlOptions {
  source?: "auto" | "open-meteo-cams" | "cpcb" | "demo-seed";
  days?: number;
  incremental?: boolean;
  allowFallback?: boolean;
  log?: (line: string) => void;
}

function interpreter(): { command: string; prefix: string[] } {
  const configured = process.env.VAYU_PYTHON;
  if (configured) return { command: configured, prefix: [] };
  if (process.platform === "win32") return { command: "python", prefix: [] };
  return { command: "python3", prefix: [] };
}

const MAX_RUNTIME_MS = 10 * 60_000;

export function runPythonEtl(options: PythonEtlOptions = {}): Promise<RunResult> {
  const { command, prefix } = interpreter();
  const args = [...prefix, "-m", "etl_py", "--json"];
  if (options.source) args.push(`--source=${options.source}`);
  if (typeof options.days === "number") args.push(`--days=${Math.max(1, Math.min(92, options.days))}`);
  if (options.incremental) args.push("--incremental");
  if (options.allowFallback === false) args.push("--no-fallback");

  return new Promise<RunResult>((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      env: {
        ...process.env,
        PYTHONIOENCODING: "utf-8",
        PYTHONUTF8: "1",
        PYTHONUNBUFFERED: "1",
      },
      windowsHide: true,
    });

    let stdout = "";
    let stderrAll = "";
    let stderrBuffer = "";
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error("Python ETL exceeded the 10 minute timeout"));
    }, MAX_RUNTIME_MS);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");

    child.stdout.on("data", (chunk: string) => {
      stdout += chunk;
    });

    child.stderr.on("data", (chunk: string) => {
      stderrAll += chunk;
      stderrBuffer += chunk;
      let index = stderrBuffer.indexOf("\n");
      while (index >= 0) {
        const line = stderrBuffer.slice(0, index).replace(/\r$/, "");
        stderrBuffer = stderrBuffer.slice(index + 1);
        if (line.trim()) options.log?.(line);
        index = stderrBuffer.indexOf("\n");
      }
    });

    child.on("error", (err: NodeJS.ErrnoException) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err.code === "ENOENT") {
        reject(
          new Error(
            `Python interpreter not found (tried "${command}"). Install Python 3.11+ or set VAYU_PYTHON to its full path.`,
          ),
        );
        return;
      }
      reject(err);
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (stderrBuffer.trim()) options.log?.(stderrBuffer.replace(/\r$/, ""));

      if (code !== 0) {
        const tail = stderrAll.trim().split("\n").slice(-6).join("\n");
        reject(new Error(tail || `Python ETL exited with code ${code}`));
        return;
      }

      const line = stdout
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean)
        .pop();
      if (!line) {
        reject(new Error("Python ETL produced no summary output"));
        return;
      }
      try {
        const parsed = JSON.parse(line) as RunResult;
        if (typeof parsed.id !== "number" || typeof parsed.accepted !== "number") {
          throw new Error("summary shape mismatch");
        }
        resolve({ ...parsed, warnings: parsed.warnings ?? [] });
      } catch (err) {
        reject(new Error(`Could not parse Python ETL summary: ${(err as Error).message}`));
      }
    });
  });
}

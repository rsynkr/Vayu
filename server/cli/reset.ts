import fs from "node:fs";
import path from "node:path";
import { DB_PATH } from "../config";

for (const suffix of ["", "-wal", "-shm"]) {
  const file = DB_PATH + suffix;
  if (fs.existsSync(file)) {
    fs.rmSync(file);
    console.log(`removed ${path.basename(file)}`);
  }
}
console.log("Database reset. Run `npm run etl` or start the server to re-ingest.");

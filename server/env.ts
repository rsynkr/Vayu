/*
 * Load .env before any module reads process.env.
 * Imported first from server entrypoints; safe when no file exists.
 */
try {
  (process as unknown as { loadEnvFile: (path?: string) => void }).loadEnvFile();
} catch {
  /* no .env file — environment variables are used as-is */
}

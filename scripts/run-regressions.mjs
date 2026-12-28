import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
const directory = fileURLToPath(new URL(".", import.meta.url));
const root = fileURLToPath(new URL("../", import.meta.url));
const pglite = fileURLToPath(import.meta.resolve("@electric-sql/pglite"));
const tests = readdirSync(directory).filter(name => /^verify-.*\.(?:mjs|cjs)$/.test(name)).sort().map(name => "scripts/" + name);
if (!tests.length) throw Error("No regression tests found");
const result = spawnSync(process.execPath, ["--test", "--test-concurrency=4", ...tests], {
  cwd: root, stdio: "inherit", env: { ...process.env, PGLITE_MODULE: pglite, EBA_PGLITE_MODULE: pglite },
});
if (result.error) throw result.error;
process.exit(result.status ?? 1);

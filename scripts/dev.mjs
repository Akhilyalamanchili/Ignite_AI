import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const frontend = resolve(root, "frontend");
const requireFrontend = createRequire(resolve(frontend, "package.json"));
const vite = resolve(dirname(requireFrontend.resolve("vite/package.json")), "bin/vite.js");
const python = resolve(root, process.platform === "win32" ? ".venv/Scripts/python.exe" : ".venv/bin/python");
const children = new Set();
let stopping = false;

function stop(code) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  for (const child of children) child.kill("SIGTERM");
}

function start(command, args, cwd, detached = false) {
  const child = spawn(command, args, { cwd, detached, stdio: "inherit" });
  children.add(child);
  child.on("error", error => {
    console.error(error.message);
    stop(1);
  });
  child.on("close", (code, signal) => {
    children.delete(child);
    stop(code ?? (signal === "SIGINT" ? 130 : 1));
  });
}

process.on("SIGINT", () => stop(130));
process.on("SIGTERM", () => stop(143));
// Let the backend close SUMO itself when the launcher receives Ctrl+C.
start(python, ["-m", "uvicorn", "backend.app:app", "--host", "127.0.0.1", "--port", "8000", "--reload", "--reload-dir", resolve(root, "backend")], root, process.platform !== "win32");
start(process.execPath, [vite, "--host", "0.0.0.0"], frontend);

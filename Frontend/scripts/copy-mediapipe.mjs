import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendRoot = path.resolve(__dirname, "..");
const srcDir = path.join(frontendRoot, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const destDir = path.join(frontendRoot, "public", "mediapipe", "wasm");

if (!fs.existsSync(srcDir)) {
  console.error(`MediaPipe wasm directory not found at ${srcDir}`);
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });

const entries = fs.readdirSync(srcDir, { withFileTypes: true });
let copied = 0;
for (const entry of entries) {
  if (!entry.isFile()) continue;
  fs.copyFileSync(path.join(srcDir, entry.name), path.join(destDir, entry.name));
  copied++;
}

console.log(`Copied ${copied} MediaPipe wasm file(s) to public/mediapipe/wasm`);

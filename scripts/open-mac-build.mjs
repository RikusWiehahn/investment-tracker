import { execFileSync } from "child_process";
import { readdirSync, statSync } from "fs";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const macosDir = join(root, "src-tauri", "target", "release", "bundle", "macos");

let names;
try {
	names = readdirSync(macosDir);
} catch {
	console.error("No macOS bundle folder yet. Run:\n  npm run tauri build\n");
	process.exit(1);
}

const apps = names.filter((n) => n.endsWith(".app"));
if (apps.length === 0) {
	console.error("No .app in", macosDir, "\nRun:\n  npm run tauri build\n");
	process.exit(1);
}

let best = apps[0];
let bestTime = 0;
for (const name of apps) {
	const t = statSync(join(macosDir, name)).mtimeMs;
	if (t >= bestTime) {
		bestTime = t;
		best = name;
	}
}

const appPath = join(macosDir, best);
console.log("Opening", appPath);
execFileSync("open", [appPath], { stdio: "inherit" });

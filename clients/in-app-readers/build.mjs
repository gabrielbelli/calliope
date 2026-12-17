// Builds dist/browser (load it unpacked) and dist/obsidian (copy it into a vault's plugins).
// dist is committed: installing Calliope must not need Node.
import { build } from "esbuild";
import { cpSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
const common = { bundle: true, target: "es2022", logLevel: "info", legalComments: "none",
                 banner: { js: "// Built from clients/in-app-readers/src by build.mjs. Parts are MIT: see LICENSE-THIRD-PARTY." } };
await build({ ...common, entryPoints: ["src/browser/content.ts"], outdir: "dist/browser", format: "iife" });
await build({ ...common, entryPoints: ["background", "offscreen", "options"].map((name) => `src/browser/${name}.ts`),
              outdir: "dist/browser", format: "esm" });
// Obsidian brings its own CodeMirror, and a second copy would not recognise its editors.
await build({ ...common, entryPoints: ["src/obsidian/main.ts"], outdir: "dist/obsidian", format: "cjs",
              external: ["obsidian", "electron", "@codemirror/*", "node:*"] });
for (const file of ["manifest.json", "offscreen.html", "options.html", "icons"]) {
  cpSync(`src/browser/${file}`, `dist/browser/${file}`, { recursive: true });
}
for (const file of ["manifest.json", "styles.css"]) cpSync(`src/obsidian/${file}`, `dist/obsidian/${file}`);
for (const half of ["browser", "obsidian"]) cpSync("src/vendor/LICENSE", `dist/${half}/LICENSE-THIRD-PARTY`);

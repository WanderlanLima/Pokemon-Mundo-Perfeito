/**
 * Atualiza system.json para uma release: versão, url, manifest e download.
 * Uso: node scripts/release.mjs v0.2.0 usuario/repositorio
 */
import { readFileSync, writeFileSync } from "node:fs";

const [tag, repo] = process.argv.slice(2);
if (!tag || !repo) {
  console.error("Uso: node scripts/release.mjs <tag> <usuario/repositorio>");
  process.exit(1);
}
const version = tag.replace(/^v/, "");
const path = new URL("../system.json", import.meta.url);
const system = JSON.parse(readFileSync(path, "utf8"));
system.version = version;
system.url = `https://github.com/${repo}`;
system.manifest = `https://github.com/${repo}/releases/latest/download/system.json`;
system.download = `https://github.com/${repo}/releases/download/${tag}/system.zip`;
writeFileSync(path, JSON.stringify(system, null, 2) + "\n");
console.log(`system.json → ${version}\n  manifest: ${system.manifest}\n  download: ${system.download}`);

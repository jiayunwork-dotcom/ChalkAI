#!/usr/bin/env node
/**
 * Prepares the Vite output for public release.
 *
 * ChalkAI generates source maps for debugging and for Sentry CLI uploads, but
 * the files that are actually published under `excalidraw-app/build` must not
 * contain:
 *   - standalone `*.map` files
 *   - inline source maps (`sourceMappingURL=data:...`)
 *   - source-map references (`//# sourceMappingURL=...`)
 *
 * This script therefore:
 *   1. moves every `*.map` out of the public tree into
 *      `excalidraw-app/build-sourcemaps/` (same relative layout) for the
 *      Sentry sourcemaps upload,
 *   2. strips standalone `sourceMappingURL`/`sourceMapURL` reference lines
 *      from shipped `.js`/`.css` files,
 *   3. writes `build-sourcemaps/manifest.json` describing the moved maps.
 *
 * The public tree is only modified by this deterministic build step; running
 * the Sentry upload afterwards stages copies and never touches `build/`.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

const APP_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.resolve(process.argv[2] || path.join(APP_DIR, "build"));
const MAPS_DIR = path.resolve(
  process.argv[3] || path.join(APP_DIR, "build-sourcemaps"),
);

/**
 * Removes standalone source-map reference lines from generated JS/CSS.
 * Every reference emitted by Rollup/esbuild/workbox is a dedicated footer
 * line of the form `//# sourceMappingURL=...` or `/*# sourceMappingURL=... *\/`.
 *
 * @param {string} content
 * @returns {string}
 */
function stripSourceMappingReferences(content) {
  return content
    .split(/\r?\n/)
    .filter((line) => {
      const trimmed = line.trim();
      return !(
        /^\/\/[#@]\s*sourceMappingURL\s*=/.test(trimmed) ||
        /^\/\*[#@]\s*sourceMappingURL\s*=.*\*\/$/.test(trimmed)
      );
    })
    .join("\n")
    .replace(/\n{3,}$/, "\n\n");
}

/**
 * Recursively lists files under `dir` matching `predicate`.
 * @param {string} dir
 * @param {(name: string) => boolean} predicate
 * @returns {string[]}
 */
function listFiles(dir, predicate) {
  /** @type {string[]} */
  const results = [];
  if (!fs.existsSync(dir)) {
    return results;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFiles(fullPath, predicate));
    } else if (entry.isFile() && predicate(entry.name)) {
      results.push(fullPath);
    }
  }
  return results;
}

function sha256(filePath) {
  return crypto
    .createHash("sha256")
    .update(fs.readFileSync(filePath))
    .digest("hex");
}

function moveFile(source, destination) {
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  try {
    fs.renameSync(source, destination);
  } catch (error) {
    // Cross-device fallback (build/ and build-sourcemaps are normally on the
    // same volume, but keep this robust).
    if (error.code === "EXDEV") {
      fs.copyFileSync(source, destination);
      fs.unlinkSync(source);
    } else {
      throw error;
    }
  }
}

function main() {
  if (!fs.existsSync(PUBLIC_DIR)) {
    console.error(
      `[prepare-public-release] Public build directory not found: ${PUBLIC_DIR}`,
    );
    process.exit(1);
  }

  fs.mkdirSync(MAPS_DIR, { recursive: true });

  // 1. Move source maps out of the public tree.
  const mapFiles = listFiles(PUBLIC_DIR, (name) => name.endsWith(".map"));
  /** @type {Array<{map: string, asset: string, bytes: number, sha256: string}>} */
  const manifestMaps = [];

  for (const mapFile of mapFiles) {
    const relativeMap = path.relative(PUBLIC_DIR, mapFile);
    const destination = path.join(MAPS_DIR, relativeMap);
    const stat = fs.statSync(mapFile);
    const hash = sha256(mapFile);
    moveFile(mapFile, destination);

    manifestMaps.push({
      map: relativeMap.split(path.sep).join("/"),
      asset: relativeMap
        .replace(/\.map$/, "")
        .split(path.sep)
        .join("/"),
      bytes: stat.size,
      sha256: hash,
    });
    console.log(
      `[prepare-public-release] moved map ${relativeMap} -> ${path.relative(
        APP_DIR,
        destination,
      )}`,
    );
  }

  // 2. Strip map references from shipped JS/CSS.
  const textAssets = listFiles(PUBLIC_DIR, (name) =>
    /\.(js|css|mjs)$/.test(name),
  );
  let strippedCount = 0;
  for (const assetFile of textAssets) {
    const original = fs.readFileSync(assetFile, "utf8");
    if (!/sourceMappingURL/.test(original)) {
      continue;
    }
    const sanitized = stripSourceMappingReferences(original);
    if (sanitized !== original) {
      fs.writeFileSync(assetFile, sanitized);
      strippedCount += 1;
      console.log(
        `[prepare-public-release] stripped sourceMappingURL from ${path.relative(
          PUBLIC_DIR,
          assetFile,
        )}`,
      );
    }
  }

  // 3. Fail loudly if any map reference survives in the public tree.
  const survivingReferences = textAssets
    .map((file) => ({
      file,
      content: fs.readFileSync(file, "utf8"),
    }))
    .filter(({ content }) => /sourceMappingURL\s*=/.test(content));

  if (survivingReferences.length > 0) {
    for (const { file } of survivingReferences) {
      console.error(
        `[prepare-public-release] sourceMappingURL still present in ${path.relative(
          PUBLIC_DIR,
          file,
        )}`,
      );
    }
    process.exit(2);
  }

  // 4. Write the manifest consumed by the Sentry upload script.
  const manifest = {
    version: 1,
    publicDir: path.relative(APP_DIR, PUBLIC_DIR).split(path.sep).join("/"),
    mapsDir: path.relative(APP_DIR, MAPS_DIR).split(path.sep).join("/"),
    mapCount: manifestMaps.length,
    maps: manifestMaps.sort((a, b) => a.map.localeCompare(b.map)),
  };
  fs.writeFileSync(
    path.join(MAPS_DIR, "manifest.json"),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );

  console.log(
    `[prepare-public-release] done: ${
      manifestMaps.length
    } map(s) moved to ${path.relative(
      APP_DIR,
      MAPS_DIR,
    )}, ${strippedCount} asset(s) stripped.`,
  );
}

if (require.main === module) {
  main();
}

module.exports = {
  stripSourceMappingReferences,
  listFiles,
  PUBLIC_DIR,
  MAPS_DIR,
};

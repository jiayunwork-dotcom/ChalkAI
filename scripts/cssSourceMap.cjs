/**
 * Relocatable development CSS source maps for @excalidraw/excalidraw.
 *
 * The esbuild + esbuild-sass-plugin pipeline emits `dist/dev/index.css.map`
 * with source entries that are relative to `dist/dev` (e.g.
 * `../../components/ToolIcon.scss`) and, because `buildPackage.js`
 * precompiles relative `@use` rules into absolute `file://` URLs, the
 * embedded `sourcesContent` of every entry stylesheet contains the build
 * machine's absolute directory.
 *
 * A tarball produced by `npm pack` only contains `dist/*`, so the relative
 * source addresses do not point at anything inside the extracted package and
 * the embedded source text leaks the build path.
 *
 * This module:
 *   1. rewrites every map `source` to a stable, repository-root-relative id
 *      (e.g. `packages/excalidraw/components/ToolIcon.scss`),
 *   2. restores `sourcesContent` from the original files on disk (the
 *      precompiled text is never the authoritative source),
 *   3. ships the original Sass files inside `dist/dev/<source-id>` so the
 *      map addresses resolve using only package files,
 *   4. writes a deterministic `source-map-manifest.json` binding the CSS and
 *      map bytes plus every source hash to the build,
 *   5. verifies a packed `dist/dev` tree (used by the package `prepack`
 *      hook) and resolves generated CSS positions back to Sass line/column.
 *
 * The VLQ mapping string is never rewritten, so generated -> original
 * positions keep exactly the accuracy produced by the Sass compiler.
 */

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { fileURLToPath } = require("node:url");

const SCHEMA_VERSION = 1;
const MANIFEST_NAME = "source-map-manifest.json";
const CSS_MAP_NAME = "index.css.map";
const CSS_NAME = "index.css";
const EXCALIDRAW_PACKAGE_REL = path.join("packages", "excalidraw");

/**
 * @typedef {Object} CssSourceMapPosition
 * @property {string|null} source canonical repository-relative source id
 * @property {number} sourceIndex index of the source in the map
 * @property {number} line 1-based original source line
 * @property {number} column 0-based original source column
 * @property {string|null} name mapped name (CSS maps usually have none)
 * @property {string|null} sourceLine the original source line text
 */

function sha256(content) {
  return crypto.createHash("sha256").update(content).digest("hex");
}

function sha256File(file) {
  return sha256(fs.readFileSync(file));
}

function defaultRepoRoot() {
  // This file lives in <repoRoot>/scripts/.
  return path.resolve(__dirname, "..");
}

function defaultPackageDir(repoRoot = defaultRepoRoot()) {
  return path.join(repoRoot, EXCALIDRAW_PACKAGE_REL);
}

function toPosix(p) {
  return p.split(path.sep).join("/");
}

function isFileUrl(value) {
  return typeof value === "string" && value.startsWith("file:");
}

/**
 * Decode a single VLQ value at `pos` inside `text`.
 * Returns `{ value, pos }`.
 */
function decodeVlq(text, pos) {
  let result = 0;
  let shift = 0;
  let digit;
  do {
    if (pos >= text.length) {
      throw new Error("Malformed source map mappings: truncated VLQ segment");
    }
    const char = text[pos++];
    const digitValue = VLQ_CHAR_TO_INT.get(char);
    if (digitValue === undefined) {
      throw new Error(
        `Malformed source map mappings: unexpected VLQ character ${JSON.stringify(
          char,
        )} at offset ${pos - 1}`,
      );
    }
    digit = digitValue;
    const continuation = digit & 32;
    result += (digit & 31) << shift;
    shift += 5;
    if (shift > 35) {
      throw new Error("Malformed source map mappings: VLQ value too large");
    }
    if (!continuation) {
      break;
    }
  } while (true);
  const negative = result & 1;
  result >>= 1;
  return { value: negative ? -result : result, pos };
}

const VLQ_CHARS =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const VLQ_CHAR_TO_INT = new Map(
  Array.from(VLQ_CHARS, (char, index) => [char, index]),
);

/**
 * Encode a single integer as a VLQ string (used by tests/fixtures).
 */
function encodeVlq(value) {
  let num = value < 0 ? (-value << 1) | 1 : value << 1;
  let out = "";
  do {
    let digit = num & 31;
    num >>= 5;
    if (num > 0) {
      digit |= 32;
    }
    out += VLQ_CHARS[digit];
  } while (num > 0);
  return out;
}

/**
 * Decode a source-map `mappings` string into per-generated-line segments.
 *
 * Segment fields use the source-map VLQ grammar with cumulative deltas for
 * source index / original line / original column / name index; generated
 * column resets at every `;` line.
 *
 * @param {string} mappings
 * @returns {Array<Array<{generatedColumn:number, line:number, sourceIndex?:number, originalLine?:number, originalColumn?:number, nameIndex?:number}>>}
 */
function decodeMappings(mappings) {
  if (typeof mappings !== "string") {
    throw new Error("Source map mappings must be a string");
  }
  const lines = mappings.split(";");
  const decodedLines = [];

  let sourceIndex = 0;
  let originalLine = 0;
  let originalColumn = 0;
  let nameIndex = 0;

  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const lineText = lines[lineIndex];
    /** @type {Array<object>} */
    const segments = [];
    let generatedColumn = 0;

    if (lineText.length > 0) {
      for (const segmentText of lineText.split(",")) {
        let pos = 0;
        const generatedColumnDelta = decodeVlq(segmentText, pos);
        pos = generatedColumnDelta.pos;
        generatedColumn += generatedColumnDelta.value;

        /** @type {any} */
        const segment = {
          generatedColumn,
          line: lineIndex + 1, // 1-based generated line
        };

        if (pos < segmentText.length) {
          const sourceDelta = decodeVlq(segmentText, pos);
          pos = sourceDelta.pos;
          sourceIndex += sourceDelta.value;
          segment.sourceIndex = sourceIndex;

          const lineDelta = decodeVlq(segmentText, pos);
          pos = lineDelta.pos;
          originalLine += lineDelta.value;
          segment.originalLine = originalLine + 1; // expose 1-based

          const columnDelta = decodeVlq(segmentText, pos);
          pos = columnDelta.pos;
          originalColumn += columnDelta.value;
          segment.originalColumn = originalColumn; // 0-based

          if (pos < segmentText.length) {
            const nameDelta = decodeVlq(segmentText, pos);
            pos = nameDelta.pos;
            nameIndex += nameDelta.value;
            segment.nameIndex = nameIndex;
          }

          if (pos !== segmentText.length) {
            throw new Error(
              `Malformed source map mappings: trailing data in segment on line ${
                lineIndex + 1
              }`,
            );
          }
        }

        segments.push(segment);
      }
    }

    decodedLines.push(segments);
  }

  return decodedLines;
}

/**
 * Parse and structurally validate a source map, also decoding its mappings so
 * that corrupt VLQ data is rejected early.
 */
function parseCssSourceMap(mapPath) {
  const raw = fs.readFileSync(mapPath, "utf8");
  let map;
  try {
    map = JSON.parse(raw);
  } catch (error) {
    throw new Error(`Invalid source map JSON in ${mapPath}: ${error.message}`);
  }
  if (!map || typeof map !== "object" || Array.isArray(map)) {
    throw new Error(
      `Invalid source map in ${mapPath}: top-level value is not an object`,
    );
  }
  if (map.version !== 3) {
    throw new Error(
      `Invalid source map in ${mapPath}: unsupported version ${String(
        map.version,
      )} (expected 3)`,
    );
  }
  if (!Array.isArray(map.sources)) {
    throw new Error(
      `Invalid source map in ${mapPath}: "sources" is not an array`,
    );
  }
  if (typeof map.mappings !== "string") {
    throw new Error(
      `Invalid source map in ${mapPath}: "mappings" is not a string`,
    );
  }
  const decoded = decodeMappings(map.mappings);
  for (const lineSegments of decoded) {
    for (const segment of lineSegments) {
      if (
        segment.sourceIndex !== undefined &&
        (segment.sourceIndex < 0 || segment.sourceIndex >= map.sources.length)
      ) {
        throw new Error(
          `Invalid source map in ${mapPath}: mapping references source index ${segment.sourceIndex} but only ${map.sources.length} sources exist`,
        );
      }
    }
  }
  return { map, raw, decodedMappings: decoded };
}

/**
 * Resolve a source-map `sources[]` entry to an absolute path in the build
 * tree. esbuild emits entries relative to the map file location; file://
 * URLs and absolute paths are also accepted.
 */
function resolveMapSourcePath(source, options) {
  const { mapPath, packageDir, repoRoot, cwd = process.cwd() } = options;
  const mapDir = path.dirname(mapPath);

  if (isFileUrl(source)) {
    return fileURLToPath(source);
  }
  if (path.isAbsolute(source)) {
    return source;
  }

  const candidates = [
    path.resolve(mapDir, source),
    packageDir ? path.resolve(packageDir, source) : null,
    repoRoot ? path.resolve(repoRoot, source) : null,
    path.resolve(cwd, source),
  ].filter(Boolean);

  const existing = candidates.find((candidate) => fs.existsSync(candidate));
  return existing || candidates[0];
}

/**
 * Convert an absolute build-tree source path into the stable id used inside
 * the relocated map: a POSIX path relative to the repository root, e.g.
 * `packages/excalidraw/components/ToolIcon.scss`.
 */
function toRepositorySourceId(absolutePath, repoRoot) {
  const relative = path.relative(repoRoot, absolutePath);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(
      `Source ${absolutePath} is outside the repository root ${repoRoot}; cannot assign a relocatable source id`,
    );
  }
  return toPosix(relative);
}

/**
 * Resolve a generated CSS position to the original Sass position using a
 * parsed source map.
 *
 * Coordinates follow source-map convention: `line` is 1-based, `column` is
 * 0-based. Returns `null` when the line has no mappings.
 *
 * @param {object} map parsed source map (must include `mappings`)
 * @param {number} line 1-based generated line
 * @param {number} column 0-based generated column
 * @returns {CssSourceMapPosition|null}
 */
function resolveCssPosition(map, line, column) {
  if (!Number.isInteger(line) || line < 1) {
    throw new Error(
      "resolveCssPosition: line must be a positive integer (1-based)",
    );
  }
  if (!Number.isInteger(column) || column < 0) {
    throw new Error(
      "resolveCssPosition: column must be a non-negative integer (0-based)",
    );
  }

  const decoded = decodeMappings(map.mappings);
  const lineSegments = decoded[line - 1];
  if (!lineSegments || lineSegments.length === 0) {
    return null;
  }

  // Greatest lower bound on the generated column.
  let selected = null;
  for (const segment of lineSegments) {
    if (segment.generatedColumn <= column) {
      selected = segment;
    } else {
      break;
    }
  }
  if (!selected) {
    selected = lineSegments[0];
  }
  if (selected.sourceIndex === undefined) {
    return null;
  }

  const source = map.sources[selected.sourceIndex] ?? null;
  const content = Array.isArray(map.sourcesContent)
    ? map.sourcesContent[selected.sourceIndex]
    : null;
  const sourceLine =
    typeof content === "string" && selected.originalLine !== undefined
      ? content.split(/\r?\n/)[selected.originalLine - 1] ?? null
      : null;

  return {
    source,
    sourceIndex: selected.sourceIndex,
    line: selected.originalLine ?? 1,
    column: selected.originalColumn ?? 0,
    name:
      selected.nameIndex !== undefined && Array.isArray(map.names)
        ? map.names[selected.nameIndex] ?? null
        : null,
    sourceLine,
  };
}

/**
 * Load a map from disk and resolve a position (convenience wrapper used by
 * the CLI and tests).
 */
function resolveCssPositionFromFile(mapPath, line, column) {
  const { map } = parseCssSourceMap(mapPath);
  return resolveCssPosition(map, line, column);
}

/**
 * Rewrite `dist/dev/index.css.map` into a relocatable, self-contained map,
 * ship the original Sass files next to it under their repository-relative
 * ids, and write the build manifest used by the pack guard.
 *
 * Must run immediately after the esbuild dev build, while the raw map still
 * contains the build-tree-relative source addresses.
 */
function relocateDevCssSourceMap(options = {}) {
  const repoRoot = options.repoRoot || defaultRepoRoot();
  const packageDir = options.packageDir || defaultPackageDir(repoRoot);
  const devDir = path.join(packageDir, "dist", "dev");
  const mapPath = options.mapPath || path.join(devDir, CSS_MAP_NAME);
  const cssPath = options.cssPath || path.join(devDir, CSS_NAME);
  const manifestPath = options.manifestPath || path.join(devDir, MANIFEST_NAME);

  if (!fs.existsSync(mapPath)) {
    throw new Error(
      `Cannot relocate CSS source map: ${mapPath} does not exist`,
    );
  }
  if (!fs.existsSync(cssPath)) {
    throw new Error(
      `Cannot relocate CSS source map: ${cssPath} does not exist`,
    );
  }

  const { map } = parseCssSourceMap(mapPath);

  /** @type {Map<string, {id:string, content:string}>} */
  const uniqueSources = new Map();

  for (let index = 0; index < map.sources.length; index += 1) {
    const oldSource = map.sources[index];
    const absoluteSource = resolveMapSourcePath(oldSource, {
      mapPath,
      packageDir,
      repoRoot,
    });
    if (
      !fs.existsSync(absoluteSource) ||
      !fs.statSync(absoluteSource).isFile()
    ) {
      throw new Error(
        `CSS source map entry ${JSON.stringify(
          oldSource,
        )} could not be resolved to a source file (looked at ${absoluteSource})`,
      );
    }

    const id = toRepositorySourceId(absoluteSource, repoRoot);
    // Read the authoritative original source rather than the precompiled
    // text embedded by the Sass renderer (which may contain file:// URLs).
    const content = fs.readFileSync(absoluteSource, "utf8");

    map.sources[index] = id;
    if (Array.isArray(map.sourcesContent)) {
      map.sourcesContent[index] = content;
    } else {
      map.sourcesContent = map.sources.map((_unused, i) =>
        i === index ? content : null,
      );
    }

    if (!uniqueSources.has(id)) {
      uniqueSources.set(id, { id, content });
    }
  }

  // Ship the original sources at dist/dev/<repository-relative-id>, which is
  // exactly where a conventional resolver looks for a source whose `source`
  // entry is that id relative to index.css.map.
  for (const { id, content } of uniqueSources.values()) {
    const mirrorPath = path.join(devDir, id);
    fs.mkdirSync(path.dirname(mirrorPath), { recursive: true });
    fs.writeFileSync(mirrorPath, content, "utf8");
  }

  const mapBytes = `${JSON.stringify(map)}\n`;
  const cssRaw = fs.readFileSync(cssPath);
  const mapSha256 = sha256(mapBytes);
  const cssSha256 = sha256(cssRaw);

  const manifestSources = Array.from(uniqueSources.values())
    .map(({ id, content }) => ({
      id,
      sha256: sha256(content),
      bytes: Buffer.byteLength(content, "utf8"),
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const manifest = {
    schemaVersion: SCHEMA_VERSION,
    mapFile: CSS_MAP_NAME,
    cssFile: CSS_NAME,
    mapSha256,
    cssSha256,
    sourceEntries: map.sources.length,
    uniqueSourceCount: manifestSources.length,
    sources: manifestSources,
  };

  fs.writeFileSync(mapPath, mapBytes, "utf8");
  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8",
  );

  return {
    packageDir,
    devDir,
    mapPath,
    cssPath,
    manifestPath,
    mapSha256,
    cssSha256,
    sourceEntries: map.sources.length,
    uniqueSourceCount: manifestSources.length,
    sourceIds: manifestSources.map((entry) => entry.id),
  };
}

/**
 * Validate a packaged `dist/dev` CSS map tree. This is the pack-time guard:
 * a missing, unparseable, unmappable, stale (checksum mismatch) or
 * non-relocatable map makes `npm pack` fail.
 *
 * Everything checked here is contained in the package directory, so the same
 * validation can run against an extracted tarball.
 */
function verifyPackageCssSourceMap(packageDir, options = {}) {
  const errors = [];
  const repoRoot = options.repoRoot || defaultRepoRoot();
  const devDir = path.join(packageDir, "dist", "dev");
  const mapPath = path.join(devDir, CSS_MAP_NAME);
  const cssPath = path.join(devDir, CSS_NAME);
  const manifestPath = path.join(devDir, MANIFEST_NAME);

  const fail = (message) => errors.push(message);

  if (!fs.existsSync(mapPath)) {
    fail(
      `missing ${path.relative(
        packageDir,
        mapPath,
      )}: run "yarn build:packages" before "npm pack"`,
    );
    return { ok: false, errors };
  }
  if (!fs.existsSync(cssPath)) {
    fail(`missing ${path.relative(packageDir, cssPath)}`);
  }
  if (!fs.existsSync(manifestPath)) {
    fail(
      `missing ${path.relative(
        packageDir,
        manifestPath,
      )}: the dev CSS map was not relocated by scripts/buildPackage.js`,
    );
    return { ok: false, errors };
  }

  let map;
  let mapRaw;
  try {
    const parsed = parseCssSourceMap(mapPath);
    map = parsed.map;
    mapRaw = parsed.raw;
  } catch (error) {
    fail(error.message);
    return { ok: false, errors };
  }

  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  } catch (error) {
    fail(`Invalid ${MANIFEST_NAME} JSON: ${error.message}`);
    return { ok: false, errors };
  }

  if (!manifest || manifest.schemaVersion !== SCHEMA_VERSION) {
    fail(
      `Unsupported ${MANIFEST_NAME} schemaVersion ${String(
        manifest && manifest.schemaVersion,
      )} (expected ${SCHEMA_VERSION})`,
    );
  }

  const actualMapHash = sha256File(mapPath);
  if (manifest.mapSha256 && actualMapHash !== manifest.mapSha256) {
    fail(
      `${CSS_MAP_NAME} checksum mismatch: the map is not the build recorded in ${MANIFEST_NAME} (it was replaced by a stale or different map). Rebuild with "yarn build:packages" or restore the map produced by this build.`,
    );
  }

  if (fs.existsSync(cssPath) && manifest.cssSha256) {
    const actualCssHash = sha256File(cssPath);
    if (actualCssHash !== manifest.cssSha256) {
      fail(
        `${CSS_NAME} checksum mismatch with ${MANIFEST_NAME}: rebuild the package`,
      );
    }
  }

  const manifestById = new Map(
    Array.isArray(manifest.sources)
      ? manifest.sources.map((entry) => [entry.id, entry])
      : [],
  );

  const mapIds = new Set();
  if (Array.isArray(map.sources)) {
    for (let index = 0; index < map.sources.length; index += 1) {
      const id = map.sources[index];
      if (typeof id !== "string" || id.length === 0) {
        fail(`map source at index ${index} is not a non-empty string`);
        continue;
      }
      if (isFileUrl(id) || path.isAbsolute(id)) {
        fail(
          `map source ${JSON.stringify(
            id,
          )} is not relocatable (absolute path or file:// URL)`,
        );
        continue;
      }
      if (id.includes("..")) {
        fail(
          `map source ${JSON.stringify(
            id,
          )} contains parent segments and is not package-relative`,
        );
      }
      if (!manifestById.has(id)) {
        fail(
          `map source ${JSON.stringify(
            id,
          )} is not recorded in ${MANIFEST_NAME}`,
        );
      }
      mapIds.add(id);

      const content = Array.isArray(map.sourcesContent)
        ? map.sourcesContent[index]
        : null;
      if (typeof content !== "string") {
        fail(`map source ${JSON.stringify(id)} has no embedded sourcesContent`);
      } else {
        const entry = manifestById.get(id);
        if (entry && entry.sha256 && sha256(content) !== entry.sha256) {
          fail(
            `sourcesContent for ${id} does not match the hash recorded in ${MANIFEST_NAME}`,
          );
        }
        if (content.includes("file://")) {
          fail(
            `sourcesContent for ${id} still contains a file:// URL (build machine path leak)`,
          );
        }
      }

      const mirrorPath = path.join(devDir, id);
      if (!fs.existsSync(mirrorPath)) {
        fail(
          `shipped Sass source is missing inside the package: ${path.relative(
            packageDir,
            mirrorPath,
          )}`,
        );
      } else {
        const entry = manifestById.get(id);
        if (entry && entry.sha256 && sha256File(mirrorPath) !== entry.sha256) {
          fail(
            `shipped source ${id} does not match the hash recorded in ${MANIFEST_NAME}`,
          );
        }
      }
    }
  }

  for (const id of manifestById.keys()) {
    if (!mapIds.has(id)) {
      fail(
        `${MANIFEST_NAME} records source ${id} that is absent from ${CSS_MAP_NAME}`,
      );
    }
  }

  // The map file itself must not carry the current build machine's absolute
  // repository path (e.g. /workspace or /home/.../chalkai).
  if (repoRoot && mapRaw.includes(repoRoot)) {
    fail(
      `${CSS_MAP_NAME} contains the build machine repository path ${repoRoot}`,
    );
  }
  if (mapRaw.includes("file:///")) {
    fail(`${CSS_MAP_NAME} contains absolute file:/// URLs`);
  }
  if (fs.existsSync(cssPath)) {
    const cssRaw = fs.readFileSync(cssPath, "utf8");
    if (repoRoot && cssRaw.includes(repoRoot)) {
      fail(
        `${CSS_NAME} contains the build machine repository path ${repoRoot}`,
      );
    }
    if (cssRaw.includes("file:///")) {
      fail(`${CSS_NAME} contains absolute file:/// URLs`);
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    packageDir,
    mapPath,
    manifestPath,
    sourceCount: map.sources ? map.sources.length : 0,
    uniqueSourceCount: mapIds.size,
  };
}

function printVerifyResult(result) {
  if (result.ok) {
    console.info(
      `[css-source-map] OK ${path.relative(
        result.packageDir,
        result.mapPath,
      )} ` +
        `(${result.sourceCount} source entries, ${result.uniqueSourceCount} unique sources)`,
    );
    return 0;
  }
  console.error("[css-source-map] Package CSS source map verification failed:");
  for (const error of result.errors) {
    console.error(`  - ${error}`);
  }
  return 1;
}

function main(argv = process.argv.slice(2)) {
  const command = argv[0] === "lookup" ? "lookup" : "verify";
  const args = argv.slice(1);

  if (command === "lookup") {
    // lookup <packageDir> <line> <column>  (line 1-based, column 0-based)
    const [packageDirArg, lineArg, columnArg] = args;
    const packageDir = packageDirArg
      ? path.resolve(packageDirArg)
      : process.cwd();
    const line = Number(lineArg);
    const column = Number(columnArg);
    if (!Number.isInteger(line) || !Number.isInteger(column)) {
      console.error(
        "Usage: node cssSourceMap.cjs lookup <packageDir> <line(1-based)> <column(0-based)>",
      );
      return 2;
    }
    const mapPath = path.join(packageDir, "dist", "dev", CSS_MAP_NAME);
    const position = resolveCssPositionFromFile(mapPath, line, column);
    console.info(JSON.stringify(position, null, 2));
    return position ? 0 : 1;
  }

  const packageDir = args[0] ? path.resolve(args[0]) : process.cwd();
  try {
    const result = verifyPackageCssSourceMap(packageDir);
    return printVerifyResult(result);
  } catch (error) {
    console.error(`[css-source-map] ERROR: ${error.message}`);
    return 1;
  }
}

module.exports = {
  SCHEMA_VERSION,
  MANIFEST_NAME,
  CSS_MAP_NAME,
  CSS_NAME,
  sha256,
  encodeVlq,
  decodeVlq,
  decodeMappings,
  parseCssSourceMap,
  resolveMapSourcePath,
  toRepositorySourceId,
  resolveCssPosition,
  resolveCssPositionFromFile,
  relocateDevCssSourceMap,
  verifyPackageCssSourceMap,
  main,
};

if (require.main === module) {
  process.exitCode = main();
}

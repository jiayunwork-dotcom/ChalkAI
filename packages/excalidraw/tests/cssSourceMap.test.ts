import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);

const cssSourceMap = require("../../../scripts/cssSourceMap.cjs") as {
  encodeVlq: (value: number) => string;
  relocateDevCssSourceMap: (options: {
    repoRoot: string;
    packageDir: string;
  }) => {
    mapPath: string;
    manifestPath: string;
    mapSha256: string;
    uniqueSourceCount: number;
    sourceIds: string[];
  };
  resolveCssPosition: (
    map: Record<string, unknown>,
    line: number,
    column: number,
  ) => {
    source: string;
    sourceIndex: number;
    line: number;
    column: number;
    sourceLine: string | null;
  } | null;
  verifyPackageCssSourceMap: (
    packageDir: string,
    options?: { repoRoot?: string },
  ) => {
    ok: boolean;
    errors: string[];
    mapPath: string;
  };
};

const CLI_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../scripts/cssSourceMap.cjs",
);

const testDir = path.dirname(fileURLToPath(import.meta.url));
const packageDir = path.resolve(testDir, "..");
const repoRoot = path.resolve(testDir, "../../..");
const realDevDir = path.join(packageDir, "dist", "dev");
const realMapPath = path.join(realDevDir, "index.css.map");

const TOOL_ID = "packages/excalidraw/components/ToolIcon.scss";
const SPINNER_ID = "packages/excalidraw/components/Spinner.scss";
const VARIABLES_ID = "packages/excalidraw/css/variables.module.scss";

const VARIABLES_SCSS = `$shared-color: #ffffff;

@mixin toolbarButtonColorStates {
  .ToolIcon__icon {
    --icon-fill-color: var(--color-on-primary-container);
  }
}
`;

const TOOLICON_SCSS = `@use "../css/variables.module" as *;

.excalidraw {
  .ToolIcon {
    border-radius: var(--border-radius-lg);
    cursor: pointer;
  }
}
`;

const SPINNER_SCSS = `@use "../css/variables.module" as *;

.excalidraw {
  .Spinner {
    display: flex;
    height: 100%;
  }
}
`;

// Generated CSS bytes are identical before/after adding the ToolIcon comment,
// mirroring Sass stripping a silent `//` comment.
const FIXTURE_CSS = `.excalidraw .ToolIcon {
  border-radius: var(--border-radius-lg);
  cursor: pointer;
}
.excalidraw .Spinner {
  height: 100%;
}
.ToolIcon.fillable .ToolIcon__icon {
  --icon-fill-color: var(--color-on-primary-container);
}
`;

type MappingRow = {
  line: number; // 1-based generated line
  segments: Array<{
    column: number; // 0-based generated column
    source?: number;
    originalLine?: number; // 1-based
    originalColumn?: number; // 0-based
  }>;
};

/** Build a valid VLQ mappings string with the spec's cumulative deltas. */
function buildMappings(rows: MappingRow[]): string {
  const maxLine = rows.reduce((max, row) => Math.max(max, row.line), 0);
  const lines: string[] = [];
  // Cumulative source/original coordinate state carries across generated lines.
  const state = { sourceIndex: 0, originalLine: 0, originalColumn: 0 };

  for (let line = 1; line <= maxLine; line += 1) {
    const row = rows.find((candidate) => candidate.line === line);
    if (!row) {
      lines.push("");
      continue;
    }

    let generatedColumn = 0;
    const encodedSegments: string[] = [];
    for (const segment of row.segments) {
      const parts = [cssSourceMap.encodeVlq(segment.column - generatedColumn)];
      generatedColumn = segment.column;
      if (segment.source !== undefined) {
        parts.push(cssSourceMap.encodeVlq(segment.source - state.sourceIndex));
        state.sourceIndex = segment.source;
        const nextOriginalLine = (segment.originalLine ?? 1) - 1;
        parts.push(
          cssSourceMap.encodeVlq(nextOriginalLine - state.originalLine),
        );
        state.originalLine = nextOriginalLine;
        const nextOriginalColumn = segment.originalColumn ?? 0;
        parts.push(
          cssSourceMap.encodeVlq(nextOriginalColumn - state.originalColumn),
        );
        state.originalColumn = nextOriginalColumn;
      }
      encodedSegments.push(parts.join(""));
    }
    lines.push(encodedSegments.join(","));
  }
  return lines.join(";");
}

function fixtureMappingRows(toolOriginalLine = 5): MappingRow[] {
  return [
    {
      line: 2,
      segments: [
        {
          column: 2,
          source: 0,
          originalLine: toolOriginalLine,
          originalColumn: 4,
        },
      ],
    },
    {
      line: 3,
      segments: [
        {
          column: 2,
          source: 0,
          originalLine: toolOriginalLine + 1,
          originalColumn: 4,
        },
      ],
    },
    {
      line: 6,
      segments: [{ column: 2, source: 2, originalLine: 6, originalColumn: 4 }],
    },
    {
      line: 9,
      segments: [{ column: 2, source: 1, originalLine: 5, originalColumn: 4 }],
    },
  ];
}

type FixtureOptions = {
  toolIconSource?: string;
  mappingRows?: MappingRow[];
};

/**
 * Create a fake extracted/build package tree at `root` with a raw map that
 * mimics the pre-fix pipeline: build-relative sources and sourcesContent
 * containing the build machine's absolute file:// URLs.
 */
function createFixtureRepo(root: string, options: FixtureOptions = {}) {
  const pkg = path.join(root, "packages", "excalidraw");
  const componentsDir = path.join(pkg, "components");
  const cssDir = path.join(pkg, "css");
  const devDir = path.join(pkg, "dist", "dev");
  fs.mkdirSync(componentsDir, { recursive: true });
  fs.mkdirSync(cssDir, { recursive: true });
  fs.mkdirSync(devDir, { recursive: true });

  const toolIconSource = options.toolIconSource ?? TOOLICON_SCSS;
  const leakyUse = `@use "file://${root}/packages/excalidraw/css/variables.module.scss" as *;`;
  const leakyToolIcon = toolIconSource.replace(
    '@use "../css/variables.module" as *;',
    leakyUse,
  );
  const leakySpinner = SPINNER_SCSS.replace(
    '@use "../css/variables.module" as *;',
    leakyUse,
  );

  fs.writeFileSync(path.join(cssDir, "variables.module.scss"), VARIABLES_SCSS);
  fs.writeFileSync(path.join(componentsDir, "ToolIcon.scss"), toolIconSource);
  fs.writeFileSync(path.join(componentsDir, "Spinner.scss"), SPINNER_SCSS);
  fs.writeFileSync(path.join(devDir, "index.css"), FIXTURE_CSS);

  const rawMap = {
    version: 3,
    sources: [
      "../../components/ToolIcon.scss",
      "../../css/variables.module.scss",
      "../../components/Spinner.scss",
      "../../css/variables.module.scss",
    ],
    sourcesContent: [
      leakyToolIcon,
      VARIABLES_SCSS,
      leakySpinner,
      VARIABLES_SCSS,
    ],
    mappings: buildMappings(options.mappingRows ?? fixtureMappingRows()),
    names: [],
  };
  fs.writeFileSync(
    path.join(devDir, "index.css.map"),
    `${JSON.stringify(rawMap, null, 2)}\n`,
  );

  return { pkg, devDir, mapPath: path.join(devDir, "index.css.map") };
}

function makeTempRoot(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), `chalk-cssmap-${prefix}-`));
}

function readJson(file: string): Record<string, any> {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

describe("relocated dev CSS source map (package-only debugging)", () => {
  it("rewrites sources to repository-relative ids, restores clean source text and ships Sass files", () => {
    const root = makeTempRoot("functional");
    try {
      const fixture = createFixtureRepo(root);
      const result = cssSourceMap.relocateDevCssSourceMap({
        repoRoot: root,
        packageDir: fixture.pkg,
      });

      expect(result.uniqueSourceCount).toBe(3);
      expect(result.sourceIds).toEqual(
        expect.arrayContaining([TOOL_ID, SPINNER_ID, VARIABLES_ID]),
      );

      const mapRaw = fs.readFileSync(result.mapPath, "utf8");
      const map = readJson(result.mapPath);

      // No build-machine absolute directory or file:// address survives.
      expect(mapRaw).not.toContain(root);
      expect(mapRaw).not.toContain("file://");
      expect(map.sources).toEqual([
        TOOL_ID,
        VARIABLES_ID,
        SPINNER_ID,
        VARIABLES_ID,
      ]);

      // sourcesContent is the authoritative on-disk source (relative @use).
      expect(map.sourcesContent[0]).toBe(TOOLICON_SCSS);
      expect(map.sourcesContent[2]).toBe(SPINNER_SCSS);
      expect(map.sourcesContent[1]).toBe(VARIABLES_SCSS);
      expect(map.sourcesContent[3]).toBe(VARIABLES_SCSS);

      // Original Sass files are shipped inside the package at the map addresses.
      const mirrorTool = path.join(fixture.devDir, TOOL_ID);
      const mirrorSpinner = path.join(fixture.devDir, SPINNER_ID);
      const mirrorVariables = path.join(fixture.devDir, VARIABLES_ID);
      expect(fs.readFileSync(mirrorTool, "utf8")).toBe(TOOLICON_SCSS);
      expect(fs.readFileSync(mirrorSpinner, "utf8")).toBe(SPINNER_SCSS);
      expect(fs.readFileSync(mirrorVariables, "utf8")).toBe(VARIABLES_SCSS);

      const manifest = readJson(result.manifestPath);
      expect(manifest.schemaVersion).toBe(1);
      expect(manifest.mapSha256).toMatch(/^[0-9a-f]{64}$/);
      expect(manifest.cssSha256).toMatch(/^[0-9a-f]{64}$/);
      const manifestIds = manifest.sources.map(
        (entry: { id: string }) => entry.id,
      );
      expect(manifestIds).toEqual([SPINNER_ID, TOOL_ID, VARIABLES_ID].sort());

      // The pack guard accepts the relocated tree.
      const verification = cssSourceMap.verifyPackageCssSourceMap(fixture.pkg, {
        repoRoot: root,
      });
      expect(verification.ok, verification.errors.join("\n")).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("resolves generated CSS positions to the exact Sass file, line and column", () => {
    const root = makeTempRoot("lookup");
    try {
      const fixture = createFixtureRepo(root);
      cssSourceMap.relocateDevCssSourceMap({
        repoRoot: root,
        packageDir: fixture.pkg,
      });
      const map = readJson(fixture.mapPath);

      const tool = cssSourceMap.resolveCssPosition(map, 2, 2);
      expect(tool).not.toBeNull();
      expect(tool!.source).toBe(TOOL_ID);
      expect(tool!.line).toBe(5);
      expect(tool!.column).toBe(4);
      expect(tool!.sourceLine).toBe(
        "    border-radius: var(--border-radius-lg);",
      );

      const toolCursor = cssSourceMap.resolveCssPosition(map, 3, 2);
      expect(toolCursor!.line).toBe(6);
      expect(toolCursor!.sourceLine).toBe("    cursor: pointer;");

      const spinner = cssSourceMap.resolveCssPosition(map, 6, 2);
      expect(spinner!.source).toBe(SPINNER_ID);
      expect(spinner!.line).toBe(6);
      expect(spinner!.column).toBe(4);
      expect(spinner!.sourceLine).toBe("    height: 100%;");

      const shared = cssSourceMap.resolveCssPosition(map, 9, 2);
      expect(shared!.source).toBe(VARIABLES_ID);
      expect(shared!.line).toBe(5);
      expect(shared!.column).toBe(4);
      expect(shared!.sourceLine).toBe(
        "    --icon-fill-color: var(--color-on-primary-container);",
      );

      // ToolIcon and Spinner reference the same shared Sass file; after
      // canonicalization both map entries are the identical source id.
      const sharedEntries = map.sources
        .map((source: string, index: number) => ({ source, index }))
        .filter((entry: { source: string }) => entry.source === VARIABLES_ID);
      expect(sharedEntries.length).toBe(2);
      expect(new Set(sharedEntries.map((entry) => entry.source)).size).toBe(1);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("produces byte-identical dev CSS, map and manifest from different absolute build roots", () => {
    const rootA = makeTempRoot("repro-a");
    const rootB = makeTempRoot("repro-b");
    try {
      const fixtureA = createFixtureRepo(rootA);
      const fixtureB = createFixtureRepo(rootB);
      const resultA = cssSourceMap.relocateDevCssSourceMap({
        repoRoot: rootA,
        packageDir: fixtureA.pkg,
      });
      const resultB = cssSourceMap.relocateDevCssSourceMap({
        repoRoot: rootB,
        packageDir: fixtureB.pkg,
      });

      const mapA = fs.readFileSync(resultA.mapPath);
      const mapB = fs.readFileSync(resultB.mapPath);
      expect(mapB.equals(mapA)).toBe(true);

      const manifestA = fs.readFileSync(resultA.manifestPath);
      const manifestB = fs.readFileSync(resultB.manifestPath);
      expect(manifestB.equals(manifestA)).toBe(true);

      const cssA = fs.readFileSync(path.join(fixtureA.devDir, "index.css"));
      const cssB = fs.readFileSync(path.join(fixtureB.devDir, "index.css"));
      expect(cssB.equals(cssA)).toBe(true);

      const mapText = mapA.toString("utf8");
      expect(mapText).not.toContain(rootA);
      expect(mapText).not.toContain(rootB);
    } finally {
      fs.rmSync(rootA, { recursive: true, force: true });
      fs.rmSync(rootB, { recursive: true, force: true });
    }
  });

  it("shifts the reported source line by one after a leading comment even though CSS bytes are unchanged", () => {
    const root = makeTempRoot("comment-shift");
    try {
      const fixture = createFixtureRepo(root, {
        toolIconSource: `// leading debugging note\n${TOOLICON_SCSS}`,
        mappingRows: fixtureMappingRows(6),
      });
      const cssBefore = fs.readFileSync(path.join(fixture.devDir, "index.css"));

      cssSourceMap.relocateDevCssSourceMap({
        repoRoot: root,
        packageDir: fixture.pkg,
      });
      const map = readJson(fixture.mapPath);

      // The generated CSS is byte-identical (silent Sass comment).
      expect(cssBefore.toString("utf8")).toBe(FIXTURE_CSS);

      const tool = cssSourceMap.resolveCssPosition(map, 2, 2);
      expect(tool!.source).toBe(TOOL_ID);
      expect(tool!.line).toBe(6); // was line 5 before the comment
      expect(tool!.column).toBe(4);
      expect(tool!.sourceLine).toBe(
        "    border-radius: var(--border-radius-lg);",
      );

      const mirrorTool = fs.readFileSync(
        path.join(fixture.devDir, TOOL_ID),
        "utf8",
      );
      expect(mirrorTool.startsWith("// leading debugging note\n")).toBe(true);
      expect(
        map.sourcesContent[0].startsWith("// leading debugging note\n"),
      ).toBe(true);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

describe("npm pack source-map guard", () => {
  it("accepts a valid relocated map through the CLI used by the prepack hook", () => {
    const root = makeTempRoot("cli-ok");
    try {
      const fixture = createFixtureRepo(root);
      cssSourceMap.relocateDevCssSourceMap({
        repoRoot: root,
        packageDir: fixture.pkg,
      });

      const run = spawnSync(
        process.execPath,
        [CLI_PATH, "verify", fixture.pkg],
        {
          encoding: "utf8",
        },
      );
      expect(run.status, run.stderr).toBe(0);
      expect(run.stdout).toContain("OK");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails when the map is missing", () => {
    const root = makeTempRoot("missing");
    try {
      const pkg = path.join(root, "packages", "excalidraw");
      fs.mkdirSync(path.join(pkg, "dist", "dev"), { recursive: true });
      const result = cssSourceMap.verifyPackageCssSourceMap(pkg);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/missing.*index\.css\.map/);

      const run = spawnSync(process.execPath, [CLI_PATH, "verify", pkg], {
        encoding: "utf8",
      });
      expect(run.status).not.toBe(0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails when the map JSON cannot be parsed", () => {
    const root = makeTempRoot("bad-json");
    try {
      const fixture = createFixtureRepo(root);
      cssSourceMap.relocateDevCssSourceMap({
        repoRoot: root,
        packageDir: fixture.pkg,
      });
      fs.writeFileSync(fixture.mapPath, "this is not json {{{\n");

      const result = cssSourceMap.verifyPackageCssSourceMap(fixture.pkg);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/Invalid source map JSON/);

      const run = spawnSync(
        process.execPath,
        [CLI_PATH, "verify", fixture.pkg],
        {
          encoding: "utf8",
        },
      );
      expect(run.status).not.toBe(0);
      expect(run.stderr).toContain("verification failed");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("fails when the mappings cannot be decoded or reference unknown sources", () => {
    const root = makeTempRoot("bad-mappings");
    try {
      const fixture = createFixtureRepo(root);
      cssSourceMap.relocateDevCssSourceMap({
        repoRoot: root,
        packageDir: fixture.pkg,
      });

      fs.writeFileSync(
        fixture.mapPath,
        JSON.stringify({
          version: 3,
          sources: ["packages/excalidraw/components/ToolIcon.scss"],
          sourcesContent: [TOOLICON_SCSS],
          mappings: "@@@",
          names: [],
        }),
      );
      let result = cssSourceMap.verifyPackageCssSourceMap(fixture.pkg);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/Malformed source map mappings/);

      const badIndexMappings = [
        cssSourceMap.encodeVlq(0),
        cssSourceMap.encodeVlq(99),
        cssSourceMap.encodeVlq(0),
        cssSourceMap.encodeVlq(0),
      ].join("");
      fs.writeFileSync(
        fixture.mapPath,
        JSON.stringify({
          version: 3,
          sources: ["packages/excalidraw/components/ToolIcon.scss"],
          sourcesContent: [TOOLICON_SCSS],
          mappings: badIndexMappings,
          names: [],
        }),
      );
      result = cssSourceMap.verifyPackageCssSourceMap(fixture.pkg);
      expect(result.ok).toBe(false);
      expect(result.errors.join("\n")).toMatch(/references source index 99/);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("rejects a previous build's map substituted into the current build, then accepts the restored map", () => {
    const round1 = makeTempRoot("round1");
    const round2 = makeTempRoot("round2");
    try {
      // Round 1: clean ToolIcon source.
      const fixture1 = createFixtureRepo(round1);
      const relocated1 = cssSourceMap.relocateDevCssSourceMap({
        repoRoot: round1,
        packageDir: fixture1.pkg,
      });
      const previousMapBytes = fs.readFileSync(relocated1.mapPath);

      // Round 2: one leading comment + shifted mappings, same CSS bytes.
      const fixture2 = createFixtureRepo(round2, {
        toolIconSource: `// leading debugging note\n${TOOLICON_SCSS}`,
        mappingRows: fixtureMappingRows(6),
      });
      const relocated2 = cssSourceMap.relocateDevCssSourceMap({
        repoRoot: round2,
        packageDir: fixture2.pkg,
      });
      expect(fs.readFileSync(relocated2.mapPath).equals(previousMapBytes)).toBe(
        false,
      );

      // Substitute the previous round's map and run the exact prepack command.
      fs.writeFileSync(relocated2.mapPath, previousMapBytes);
      const stale = cssSourceMap.verifyPackageCssSourceMap(fixture2.pkg, {
        repoRoot: round2,
      });
      expect(stale.ok).toBe(false);
      expect(stale.errors.join("\n")).toMatch(/checksum mismatch/);

      const staleRun = spawnSync(
        process.execPath,
        [CLI_PATH, "verify", fixture2.pkg],
        { encoding: "utf8" },
      );
      expect(staleRun.status).not.toBe(0);

      // Restore this build's valid map (equivalent to re-running the build
      // step or putting the backed-up map back) and pack verification passes.
      cssSourceMap.relocateDevCssSourceMap({
        repoRoot: round2,
        packageDir: fixture2.pkg,
      });
      const restored = cssSourceMap.verifyPackageCssSourceMap(fixture2.pkg, {
        repoRoot: round2,
      });
      expect(restored.ok, restored.errors.join("\n")).toBe(true);

      const restoredRun = spawnSync(
        process.execPath,
        [CLI_PATH, "verify", fixture2.pkg],
        { encoding: "utf8" },
      );
      expect(restoredRun.status, restoredRun.stderr).toBe(0);
    } finally {
      fs.rmSync(round1, { recursive: true, force: true });
      fs.rmSync(round2, { recursive: true, force: true });
    }
  });

  it("hooks the verifier into the package prepack lifecycle", () => {
    const packageJson = readJson(path.join(packageDir, "package.json"));
    expect(packageJson.scripts.prepack).toContain("cssSourceMap.cjs verify");
    const buildScript = fs.readFileSync(
      path.join(repoRoot, "scripts", "buildPackage.js"),
      "utf8",
    );
    expect(buildScript).toContain("relocateDevCssSourceMap");
  });
});

describe("built @excalidraw/excalidraw dev CSS map", () => {
  const hasRealBuild = fs.existsSync(realMapPath);

  it.skipIf(!hasRealBuild)(
    "maps ToolIcon.scss and Spinner.scss declarations to the exact repo lines",
    () => {
      const map = readJson(realMapPath);
      const cssLines = fs
        .readFileSync(path.join(realDevDir, "index.css"), "utf8")
        .split("\n");

      const findAnchor = (needle: string) => {
        for (let line = 0; line < cssLines.length; line += 1) {
          const column = cssLines[line].indexOf(needle);
          if (column >= 0) {
            return { line: line + 1, column, text: cssLines[line] };
          }
        }
        throw new Error(`Generated CSS anchor not found: ${needle}`);
      };

      const toolAnchor = findAnchor("border-radius: var(--border-radius-lg);");
      const tool = cssSourceMap.resolveCssPosition(
        map,
        toolAnchor.line,
        toolAnchor.column,
      );
      expect(tool!.source).toBe(TOOL_ID);
      expect(tool!.line).toBe(5);
      expect(tool!.column).toBe(4);
      expect(tool!.sourceLine).toBe(
        "    border-radius: var(--border-radius-lg);",
      );

      const spinnerHeight = findAnchor("height: 100%;");
      const spinner = cssSourceMap.resolveCssPosition(
        map,
        spinnerHeight.line,
        spinnerHeight.column,
      );
      expect(spinner!.source).toBe(SPINNER_ID);
      expect(spinner!.line).toBe(10);
      expect(spinner!.column).toBe(4);
      expect(spinner!.sourceLine).toBe("    height: 100%;");

      const spinnerStroke = findAnchor("stroke: var(--spinner-color);");
      const stroke = cssSourceMap.resolveCssPosition(
        map,
        spinnerStroke.line,
        spinnerStroke.column,
      );
      expect(stroke!.source).toBe(SPINNER_ID);
      expect(stroke!.line).toBe(23);
      expect(stroke!.column).toBe(6);
      expect(stroke!.sourceLine).toBe("      stroke: var(--spinner-color);");

      // The shared Sass file referenced by both components is one source id.
      const sharedAnchor = findAnchor(
        "--icon-fill-color: var(--color-on-primary-container);",
      );
      const shared = cssSourceMap.resolveCssPosition(
        map,
        sharedAnchor.line,
        sharedAnchor.column,
      );
      expect(shared!.source).toBe(VARIABLES_ID);
      expect(shared!.line).toBe(37);
      expect(shared!.column).toBe(8);
      expect(shared!.sourceLine).toBe(
        "        --icon-fill-color: var(--color-on-primary-container);",
      );
      expect(
        map.sources.filter((source: string) => source === VARIABLES_ID).length,
      ).toBeGreaterThanOrEqual(2);

      // The shipped mirror files let a package-only reader open the source line.
      for (const position of [tool, spinner, stroke, shared]) {
        const mirrorFile = path.join(realDevDir, position!.source);
        expect(fs.existsSync(mirrorFile)).toBe(true);
        const mirrorLines = fs.readFileSync(mirrorFile, "utf8").split("\n");
        expect(mirrorLines[position!.line - 1]).toBe(position!.sourceLine);
      }

      const mapRaw = fs.readFileSync(realMapPath, "utf8");
      expect(mapRaw).not.toContain("file:///");
      expect(mapRaw).not.toContain(repoRoot);
    },
  );

  it.skipIf(!hasRealBuild)(
    "passes the pack verifier against the built dist",
    () => {
      const result = cssSourceMap.verifyPackageCssSourceMap(packageDir);
      expect(result.ok, result.errors.join("\n")).toBe(true);
    },
  );

  const tgzFiles = fs.existsSync(packageDir)
    ? fs
        .readdirSync(packageDir)
        .filter((file) => file.endsWith(".tgz"))
        .map((file) => path.join(packageDir, file))
        .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)
    : [];
  const latestTgz = tgzFiles[0];

  it.skipIf(!latestTgz)(
    "an unpacked tarball supports the full Sass lookup using only package files",
    () => {
      const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), "chalk-tgz-"));
      try {
        execFileSync("tar", ["-xzf", latestTgz!, "-C", extractDir], {
          stdio: "pipe",
        });
        const extractedPackage = path.join(extractDir, "package");
        const extractedDev = path.join(extractedPackage, "dist", "dev");
        const extractedMapPath = path.join(extractedDev, "index.css.map");
        expect(fs.existsSync(extractedMapPath)).toBe(true);

        // The guard passes inside the extracted package too.
        const verification =
          cssSourceMap.verifyPackageCssSourceMap(extractedPackage);
        expect(verification.ok, verification.errors.join("\n")).toBe(true);

        const mapRaw = fs.readFileSync(extractedMapPath, "utf8");
        expect(mapRaw).not.toContain("file:///");
        expect(mapRaw).not.toContain(repoRoot);
        const map = readJson(extractedMapPath);
        expect(
          map.sources.every((source: string) => !path.isAbsolute(source)),
        ).toBe(true);

        const cssLines = fs
          .readFileSync(path.join(extractedDev, "index.css"), "utf8")
          .split("\n");
        const findAnchor = (needle: string) => {
          for (let line = 0; line < cssLines.length; line += 1) {
            const column = cssLines[line].indexOf(needle);
            if (column >= 0) {
              return { line: line + 1, column };
            }
          }
          throw new Error(`Anchor not found in packed CSS: ${needle}`);
        };

        const toolAnchor = findAnchor(
          "border-radius: var(--border-radius-lg);",
        );
        const tool = cssSourceMap.resolveCssPosition(
          map,
          toolAnchor.line,
          toolAnchor.column,
        );
        expect(tool!.source).toBe(TOOL_ID);
        expect(tool!.line).toBe(5);

        // Read the original line from the file shipped inside the package.
        const toolSourceFile = path.join(extractedDev, tool!.source);
        const toolSourceLines = fs
          .readFileSync(toolSourceFile, "utf8")
          .split("\n");
        expect(toolSourceLines[tool!.line - 1]).toBe(tool!.sourceLine);
        expect(toolSourceLines[tool!.line - 1]).toBe(
          "    border-radius: var(--border-radius-lg);",
        );

        const spinnerAnchor = findAnchor("height: 100%;");
        const spinner = cssSourceMap.resolveCssPosition(
          map,
          spinnerAnchor.line,
          spinnerAnchor.column,
        );
        expect(spinner!.source).toBe(SPINNER_ID);
        const spinnerSourceFile = path.join(extractedDev, spinner!.source);
        const spinnerSourceLines = fs
          .readFileSync(spinnerSourceFile, "utf8")
          .split("\n");
        expect(spinnerSourceLines[spinner!.line - 1]).toBe("    height: 100%;");

        // Both components resolve the shared Sass file to one package source.
        const sharedAnchor = findAnchor(
          "--icon-fill-color: var(--color-on-primary-container);",
        );
        const shared = cssSourceMap.resolveCssPosition(
          map,
          sharedAnchor.line,
          sharedAnchor.column,
        );
        expect(shared!.source).toBe(VARIABLES_ID);
        expect(fs.existsSync(path.join(extractedDev, VARIABLES_ID))).toBe(true);
      } finally {
        fs.rmSync(extractDir, { recursive: true, force: true });
      }
    },
  );
});

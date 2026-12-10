import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

import { describe, expect, it } from "vitest";

const require = createRequire(import.meta.url);
const { stripSourceMappingReferences } =
  require("../scripts/prepare-public-release.cjs") as {
    stripSourceMappingReferences: (content: string) => string;
  };

const testDir = path.dirname(fileURLToPath(import.meta.url));
const appDir = path.resolve(testDir, "..");
const repoRoot = path.resolve(appDir, "..");
const buildDir = path.join(appDir, "build");

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

describe("public release source-map sanitization", () => {
  it("removes standalone sourceMappingURL footer lines while keeping code intact", () => {
    const code =
      "const a=1;function t(){return a+1}\n//# sourceMappingURL=index-abc.js.map\n";
    const sanitized = stripSourceMappingReferences(code);
    expect(sanitized).not.toContain("sourceMappingURL");
    expect(sanitized).toContain("function t(){return a+1}");
    expect(sanitized.trimEnd().endsWith("}")).toBe(true);
  });

  it("removes block-style sourceMappingURL references", () => {
    const css = "body{color:red}\n/*# sourceMappingURL=index-abc.css.map */\n";
    const sanitized = stripSourceMappingReferences(css);
    expect(sanitized).not.toContain("sourceMappingURL");
    expect(sanitized).toContain("body{color:red}");
  });
});

describe("private Mistral credential boundary in source", () => {
  it("client source never reads VITE_APP_MISTRAL_API_KEY or calls api.mistral.ai directly", () => {
    const sourceRoots = [path.join(repoRoot, "packages", "excalidraw"), appDir];
    const violations: string[] = [];

    for (const root of sourceRoots) {
      for (const file of walkFiles(root)) {
        if (!/\.(ts|tsx|js|mjs|cjs)$/.test(file)) {
          continue;
        }
        if (
          file.includes(`${path.sep}node_modules${path.sep}`) ||
          file.includes(`${path.sep}build${path.sep}`) ||
          file.includes(`${path.sep}build-sourcemaps${path.sep}`) ||
          file.endsWith(".test.ts") ||
          file.endsWith(".test.tsx") ||
          file.endsWith(".spec.ts")
        ) {
          continue;
        }
        const content = fs.readFileSync(file, "utf8");
        if (/import\.meta\.env\.VITE_APP_MISTRAL_API_KEY/.test(content)) {
          violations.push(
            `${file}: reads the private VITE_APP_MISTRAL_API_KEY`,
          );
        }
        if (/https:\/\/api\.mistral\.ai\/v1\/chat\/completions/.test(content)) {
          violations.push(`${file}: calls Mistral directly from the browser`);
        }
        if (/Authorization:\s*`?Bearer\s*\$\{apiKey\}/.test(content)) {
          violations.push(`${file}: attaches the private Bearer key`);
        }
      }
    }

    expect(violations).toEqual([]);
  });
});

describe("built public output (when excalidraw-app/build exists)", () => {
  const buildExists = fs.existsSync(path.join(buildDir, "index.html"));

  it.skipIf(!buildExists)(
    "ships no maps, map references, or private env name",
    () => {
      const files = walkFiles(buildDir);
      const mapFiles = files.filter((file) => file.endsWith(".map"));
      expect(mapFiles).toEqual([]);

      for (const file of files) {
        if (!/\.(js|mjs|css|html|json|webmanifest)$/.test(file)) {
          continue;
        }
        const content = fs.readFileSync(file, "utf8");
        expect(content).not.toMatch(/sourceMappingURL\s*=/);
        expect(content).not.toContain("VITE_APP_MISTRAL_API_KEY");
      }

      const indexHtml = fs.readFileSync(
        path.join(buildDir, "index.html"),
        "utf8",
      );
      const entryMatch = indexHtml.match(
        /<script[^>]*type="module"[^>]*src="([^"]*assets\/index-[^"]+\.js)"/,
      );
      expect(entryMatch).not.toBeNull();
      const entryPath = path.join(buildDir, entryMatch![1].replace(/^\//, ""));
      expect(fs.existsSync(entryPath)).toBe(true);
    },
  );
});

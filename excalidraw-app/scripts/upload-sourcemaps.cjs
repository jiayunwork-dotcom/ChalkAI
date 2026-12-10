#!/usr/bin/env node
/**
 * Uploads the source maps produced by `yarn build:app` to Sentry (or to a
 * local Sentry-compatible receiver during verification).
 *
 * The public tree (`excalidraw-app/build`) is already sanitized by
 * `prepare-public-release.cjs`: it contains no `.map` files and no
 * sourceMappingURL references. The maps live in
 * `excalidraw-app/build-sourcemaps/` next to a manifest.
 *
 * This script assembles a staging directory that mirrors the published
 * layout with the maps placed beside their JS/CSS assets, then runs the
 * official Sentry CLI:
 *
 *   sentry-cli sourcemaps upload <staging> --release <release> --no-rewrite
 *
 * Configuration is read from the standard Sentry CLI environment variables,
 * including `SENTRY_URL` (point this at the local receiver for the offline
 * acceptance flow), `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN`.
 *
 * The staging directory is a temporary copy: the same build's public files
 * are never modified by the upload.
 */

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const APP_DIR = path.resolve(__dirname, "..");
const PUBLIC_DIR = path.join(APP_DIR, "build");
const MAPS_DIR = path.join(APP_DIR, "build-sourcemaps");
const MANIFEST_PATH = path.join(MAPS_DIR, "manifest.json");

function copyTree(source, destination) {
  fs.mkdirSync(destination, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const sourcePath = path.join(source, entry.name);
    const destinationPath = path.join(destination, entry.name);
    if (entry.isDirectory()) {
      copyTree(sourcePath, destinationPath);
    } else if (entry.isFile()) {
      fs.copyFileSync(sourcePath, destinationPath);
    }
  }
}

function main() {
  if (!fs.existsSync(PUBLIC_DIR)) {
    console.error(
      `[sourcemaps:upload] Missing public build directory: ${PUBLIC_DIR}. Run yarn build:app first.`,
    );
    process.exit(1);
  }
  if (!fs.existsSync(MANIFEST_PATH)) {
    console.error(
      `[sourcemaps:upload] Missing ${MANIFEST_PATH}. Run yarn build:app first.`,
    );
    process.exit(1);
  }

  const manifest = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8"));
  const release =
    process.env.SENTRY_RELEASE ||
    process.env.VITE_APP_GIT_SHA ||
    `chalkai-${new Date().toISOString().replace(/[:.]/g, "-")}`;

  const stagingDir = fs.mkdtempSync(
    path.join(os.tmpdir(), "chalkai-sourcemaps-"),
  );

  try {
    // Mirror the public release (JS/CSS/HTML/assets/...).
    copyTree(PUBLIC_DIR, stagingDir);

    // Place every map next to the asset it corresponds to.
    for (const entry of manifest.maps || []) {
      const mapSource = path.join(MAPS_DIR, entry.map);
      const mapDestination = path.join(stagingDir, entry.map);
      fs.mkdirSync(path.dirname(mapDestination), { recursive: true });
      fs.copyFileSync(mapSource, mapDestination);
    }
    // Include the manifest as well so the receiver/operator can audit it.
    fs.copyFileSync(MANIFEST_PATH, path.join(stagingDir, "manifest.json"));

    const cli = process.env.SENTRY_CLI_BIN || "sentry-cli";
    const args = [
      "sourcemaps",
      "upload",
      stagingDir,
      "--release",
      release,
      "--no-rewrite",
    ];
    if (process.env.SENTRY_URL_PREFIX) {
      args.push("--url-prefix", process.env.SENTRY_URL_PREFIX);
    }
    if (process.env.SENTRY_LOG_LEVEL) {
      args.unshift("--log-level", process.env.SENTRY_LOG_LEVEL);
    }

    console.log(
      `[sourcemaps:upload] release=${release} staging=${stagingDir} maps=${
        manifest.mapCount ?? (manifest.maps || []).length
      }`,
    );
    console.log(`[sourcemaps:upload] $ ${cli} ${args.join(" ")}`);

    const result = spawnSync(cli, args, {
      stdio: "inherit",
      env: process.env,
    });

    if (result.error) {
      console.error(
        `[sourcemaps:upload] Failed to spawn ${cli}: ${result.error.message}. ` +
          `Install Sentry CLI (https://docs.sentry.io/product/cli/) or set SENTRY_CLI_BIN.`,
      );
      process.exit(127);
    }
    process.exitCode = result.status ?? 0;
  } finally {
    // Keep the staging tree on failure? Remove it on success only is hard to
    // know here; sentry-cli has already read the files synchronously via
    // spawnSync, so the copy is safe to remove.
    try {
      fs.rmSync(stagingDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup errors
    }
  }
}

main();

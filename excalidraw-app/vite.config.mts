import path from "path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import svgrPlugin from "vite-plugin-svgr";
import { ViteEjsPlugin } from "vite-plugin-ejs";
import { VitePWA } from "vite-plugin-pwa";
import checker from "vite-plugin-checker";
import { createHtmlPlugin } from "vite-plugin-html";
import Sitemap from "vite-plugin-sitemap";
import { woff2BrowserPlugin } from "../scripts/woff2/woff2-vite-plugins";

/**
 * Public runtime configuration bootstrap.
 *
 * `VITE_APP_AI_BACKEND` is a *public* service address, but inlining it via
 * `import.meta.env` would bake it into the hashed entry chunk: rebuilding the
 * same source with only that variable changed would produce a different entry
 * path/bytes (and an already-open tab could not stay pinned to its release).
 *
 * Instead the build-time value is emitted into `index.html` as a small bootstrap
 * script that sets `window.__CHALKAI_RUNTIME_CONFIG__`. The application reads
 * it at request time (see packages/excalidraw/services/aiGateway.ts). Only an
 * explicit allow-list of public keys is serialized here; private build
 * variables such as `VITE_APP_MISTRAL_API_KEY` are never included.
 */
const RUNTIME_CONFIG_GLOBAL = "__CHALKAI_RUNTIME_CONFIG__";
const RUNTIME_PUBLIC_ENV_KEYS = ["VITE_APP_AI_BACKEND"] as const;

function chalkaiRuntimeConfigPlugin(
  envVars: Record<string, string | undefined>,
): import("vite").Plugin {
  const runtimeConfig: Record<string, string> = {};
  for (const key of RUNTIME_PUBLIC_ENV_KEYS) {
    const value = envVars[key];
    if (typeof value === "string" && value.length > 0) {
      runtimeConfig[key] = value;
    }
  }

  // Escape `<` so a URL/value can never break out of the inline <script>.
  const serializedConfig = JSON.stringify(runtimeConfig).replace(
    /</g,
    "\\u003c",
  );
  const bootstrap = `<script>window.${RUNTIME_CONFIG_GLOBAL}=Object.assign(window.${RUNTIME_CONFIG_GLOBAL}||{},${serializedConfig});</script>`;

  return {
    name: "chalkai-runtime-config",
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        if (html.includes(RUNTIME_CONFIG_GLOBAL)) {
          return html;
        }
        if (html.includes("<head>")) {
          return html.replace("<head>", `<head>${bootstrap}`);
        }
        return `${bootstrap}${html}`;
      },
    },
  };
}

export default defineConfig(({ mode }) => {
  // To load .env variables
  const envVars = loadEnv(mode, `../`);
  // https://vitejs.dev/config/
  return {
    server: {
      port: Number(envVars.VITE_APP_PORT || 3000),
      // open the browser
      open: true,
    },
    // We need to specify the envDir since now there are no
    //more located in parallel with the vite.config.ts file but in parent dir
    envDir: "../",
    // Explicit allow-list of env prefixes allowed into the CLIENT bundle.
    // Vite serializes every `VITE_*` variable (including ones supplied on the
    // build process environment, such as a private Mistral key) into
    // `import.meta.env`; when bundled code touches an env key that is not
    // statically replaced, Vite inlines the whole env object. Limiting the
    // prefixes here keeps private build secrets (VITE_APP_MISTRAL_*) and the
    // per-release public backend override (VITE_APP_AI_BACKEND is consumed at
    // runtime via the index.html bootstrap above) out of the hashed entry JS,
    // which also makes backend-only rebuilds byte-identical.
    envPrefix: [
      "VITE_APP_BACKEND_",
      "VITE_APP_LIBRARY_",
      "VITE_APP_PLUS_",
      "VITE_APP_WS_",
      "VITE_APP_FIREBASE_",
      "VITE_APP_ENABLE_",
      "VITE_APP_DISABLE_",
      "VITE_APP_DEBUG_",
      "VITE_APP_COLLAPSE_",
      "VITE_APP_DEV_",
      "VITE_APP_PWA",
      "VITE_APP_PORT",
      "VITE_APP_GIT_SHA",
      "VITE_APP_MATOMO_",
      "VITE_APP_CDN_",
    ],
    resolve: {
      alias: [
        {
          find: /^@excalidraw\/common$/,
          replacement: path.resolve(
            __dirname,
            "../packages/common/src/index.ts",
          ),
        },
        {
          find: /^@excalidraw\/common\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/common/src/$1"),
        },
        {
          find: /^@excalidraw\/element$/,
          replacement: path.resolve(
            __dirname,
            "../packages/element/src/index.ts",
          ),
        },
        {
          find: /^@excalidraw\/element\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/element/src/$1"),
        },
        {
          find: /^@excalidraw\/excalidraw$/,
          replacement: path.resolve(
            __dirname,
            "../packages/excalidraw/index.tsx",
          ),
        },
        {
          find: /^@excalidraw\/excalidraw\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/excalidraw/$1"),
        },
        {
          find: /^@excalidraw\/math$/,
          replacement: path.resolve(__dirname, "../packages/math/src/index.ts"),
        },
        {
          find: /^@excalidraw\/math\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/math/src/$1"),
        },
        {
          find: /^@excalidraw\/utils$/,
          replacement: path.resolve(
            __dirname,
            "../packages/utils/src/index.ts",
          ),
        },
        {
          find: /^@excalidraw\/utils\/(.*?)/,
          replacement: path.resolve(__dirname, "../packages/utils/src/$1"),
        },
      ],
    },
    build: {
      outDir: "build",
      rollupOptions: {
        output: {
          assetFileNames(chunkInfo) {
            if (chunkInfo?.name?.endsWith(".woff2")) {
              const family = chunkInfo.name.split("-")[0];
              return `fonts/${family}/[name][extname]`;
            }

            return "assets/[name]-[hash][extname]";
          },
          // Creating separate chunk for locales except for en and percentages.json so they
          // can be cached at runtime and not merged with
          // app precache. en.json and percentages.json are needed for first load
          // or fallback hence not clubbing with locales so first load followed by offline mode works fine. This is how CRA used to work too.
          manualChunks(id) {
            if (
              id.includes("packages/excalidraw/locales") &&
              id.match(/en.json|percentages.json/) === null
            ) {
              const index = id.indexOf("locales/");
              // Taking the substring after "locales/"
              return `locales/${id.substring(index + 8)}`;
            }

            if (id.includes("@excalidraw/mermaid-to-excalidraw")) {
              return "mermaid-to-excalidraw";
            }
          },
        },
      },
      sourcemap: "hidden",
      // don't auto-inline small assets (i.e. fonts hosted on CDN)
      assetsInlineLimit: 0,
    },
    plugins: [
      chalkaiRuntimeConfigPlugin(envVars),
      Sitemap({
        hostname: "https://excalidraw.com",
        outDir: "build",
        changefreq: "monthly",
        // Fixed timestamp so repeated builds from the same source produce
        // byte-identical public output (the plugin otherwise defaults
        // lastmod to `new Date()` at build time).
        lastmod: new Date("2026-01-01T00:00:00.000Z"),
        // its static in public folder
        generateRobotsTxt: false,
      }),
      woff2BrowserPlugin(),
      react(),
      checker({
        typescript: true,
        eslint:
          envVars.VITE_APP_ENABLE_ESLINT === "false"
            ? undefined
            : { lintCommand: 'eslint "./**/*.{js,ts,tsx}"' },
        overlay: {
          initialIsOpen: envVars.VITE_APP_COLLAPSE_OVERLAY === "false",
          badgeStyle: "margin-bottom: 4rem; margin-left: 1rem",
        },
      }),
      svgrPlugin(),
      ViteEjsPlugin(),
      VitePWA({
        registerType: "autoUpdate",
        devOptions: {
          /* set this flag to true to enable in Development mode */
          enabled: envVars.VITE_APP_ENABLE_PWA === "true",
        },

        workbox: {
          // don't precache fonts, locales and separate chunks
          globIgnores: [
            "fonts.css",
            "**/locales/**",
            "service-worker.js",
            "**/*.chunk-*.js",
          ],
          runtimeCaching: [
            {
              urlPattern: new RegExp(".+.woff2"),
              handler: "CacheFirst",
              options: {
                cacheName: "fonts",
                expiration: {
                  maxEntries: 1000,
                  maxAgeSeconds: 60 * 60 * 24 * 90, // 90 days
                },
                cacheableResponse: {
                  // 0 to cache "opaque" responses from cross-origin requests (i.e. CDN)
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: new RegExp("fonts.css"),
              handler: "StaleWhileRevalidate",
              options: {
                cacheName: "fonts",
                expiration: {
                  maxEntries: 50,
                },
              },
            },
            {
              urlPattern: new RegExp("locales/[^/]+.js"),
              handler: "CacheFirst",
              options: {
                cacheName: "locales",
                expiration: {
                  maxEntries: 50,
                  maxAgeSeconds: 60 * 60 * 24 * 30, // <== 30 days
                },
              },
            },
            {
              urlPattern: new RegExp(".chunk-.+.js"),
              handler: "CacheFirst",
              options: {
                cacheName: "chunk",
                expiration: {
                  maxEntries: 50,
                  maxAgeSeconds: 60 * 60 * 24 * 90, // <== 90 days
                },
              },
            },
          ],
          maximumFileSizeToCacheInBytes: 2.3 * 1024 ** 2, // 2.3MB
        },
        manifest: {
          short_name: "ChalkAI",
          name: "ChalkAI",
          description:
            "ChalkAI is a whiteboard tool that lets you easily sketch diagrams that have a hand-drawn feel to them.",
          icons: [
            {
              src: "android-chrome-192x192.png",
              sizes: "192x192",
              type: "image/png",
            },
            {
              src: "apple-touch-icon.png",
              type: "image/png",
              sizes: "180x180",
            },
            {
              src: "favicon-32x32.png",
              sizes: "32x32",
              type: "image/png",
            },
            {
              src: "favicon-16x16.png",
              sizes: "16x16",
              type: "image/png",
            },
          ],
          start_url: "/",
          id: "excalidraw",
          display: "standalone",
          theme_color: "#121212",
          background_color: "#ffffff",
          file_handlers: [
            {
              action: "/",
              accept: {
                "application/vnd.excalidraw+json": [".excalidraw"],
              },
            },
          ],
          share_target: {
            action: "/web-share-target",
            method: "POST",
            enctype: "multipart/form-data",
            params: {
              files: [
                {
                  name: "file",
                  accept: [
                    "application/vnd.excalidraw+json",
                    "application/json",
                    ".excalidraw",
                  ],
                },
              ],
            },
          },
          screenshots: [
            {
              src: "/screenshots/virtual-whiteboard.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/wireframe.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/illustration.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/shapes.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/collaboration.png",
              type: "image/png",
              sizes: "462x945",
            },
            {
              src: "/screenshots/export.png",
              type: "image/png",
              sizes: "462x945",
            },
          ],
        },
      }),
      createHtmlPlugin({
        minify: true,
      }),
    ],
    publicDir: "../public",
  };
});

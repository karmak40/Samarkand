/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from 'vite';
import { fileURLToPath, URL } from 'node:url';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const projectRoot = fileURLToPath(new URL('.', import.meta.url));
const appVersion = (JSON.parse(readFileSync(join(projectRoot, 'package.json'), 'utf8')) as { version: string }).version;

/**
 * Dev-only endpoint that writes a canvas snapshot to disk.
 *
 * The game renders to a canvas, so there is no DOM to inspect; being able to POST
 * a frame from the page and open the file is the only practical way to review the
 * visuals when the browser pane isn't on screen. Serve-mode only — it never ships.
 */
function screenshotEndpoint(): Plugin {
  return {
    name: 'samarkand-screenshot',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__shot', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('POST only');
          return;
        }

        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks).toString('utf8');
            const [header, payload] = body.split(',', 2);
            if (!payload) throw new Error('expected a data: URL');

            const extension = header?.includes('png') ? 'png' : 'jpg';
            const name = (req.url ?? '/frame').replace(/[^a-zA-Z0-9_-]/g, '') || 'frame';
            const target = join(projectRoot, 'dev', 'shots', `${name}.${extension}`);

            mkdirSync(dirname(target), { recursive: true });
            writeFileSync(target, Buffer.from(payload, 'base64'));

            res.statusCode = 200;
            res.end(target);
          } catch (error) {
            res.statusCode = 400;
            res.end(String(error));
          }
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [screenshotEndpoint()],
  // The e2e suite builds from no `.env` files at all (see playwright.config.ts), so
  // a developer's GameAnalytics keys can't put a consent dialog in front of the
  // screen every test expects. `e2e/` holds no `.env` files; that is the point.
  envDir: process.env.SAMARKAND_E2E ? join(projectRoot, 'e2e') : projectRoot,
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    // Honour PORT when the launcher assigns one, so two sessions can serve the
    // project side by side; otherwise fall back to Vite's usual port.
    port: process.env.PORT ? Number(process.env.PORT) : 5173,
    strictPort: false,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
  test: {
    include: ['src/**/*.test.ts', 'netlify/**/*.test.ts'],
    // Save migration and profile tests need a localStorage; jsdom is the cheapest way
    // to get one without stubbing the API and testing the stub instead.
    environment: 'jsdom',
    setupFiles: ['./src/test-setup.ts'],
    restoreMocks: true,
  },
});

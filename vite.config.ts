import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import appConfig from './app.config.json';

const projectRoot = dirname(fileURLToPath(import.meta.url));
const serviceWorkerTemplate = readFileSync(resolve(projectRoot, 'service-worker.template.js'), 'utf8');
const clientBuildVersion = hashClientFiles([
  resolve(projectRoot, 'src'),
  resolve(projectRoot, 'public'),
  resolve(projectRoot, 'index.html'),
  resolve(projectRoot, 'app.config.json'),
  resolve(projectRoot, 'service-worker.template.js'),
]);
const serviceWorkerSource = serviceWorkerTemplate.replaceAll('__CLIENT_BUILD_VERSION__', clientBuildVersion);

const manifest = {
  name: appConfig.name,
  short_name: appConfig.name,
  description: '大切な予定を複数回の通知で忘れにくくするリマインダー',
  lang: 'ja',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  orientation: 'portrait-primary',
  background_color: '#f8fafc',
  theme_color: '#2563eb',
  icons: [
    { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
    { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
  ],
};

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'app-config-assets',
      transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', appConfig.name),
      configureServer(server) {
        server.middlewares.use('/sw.js', (_request, response) => {
          response.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          response.setHeader('Cache-Control', 'no-cache');
          response.end(serviceWorkerSource);
        });
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'manifest.webmanifest', source: JSON.stringify(manifest, null, 2) });
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: serviceWorkerSource });
      },
    },
  ],
  build: {
    outDir: 'dist/client',
    sourcemap: true,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:8787',
    },
  },
});

function hashClientFiles(paths: string[]): string {
  const hash = createHash('sha256');
  for (const path of paths.flatMap(listFiles).sort()) {
    hash.update(relative(projectRoot, path).replaceAll('\\', '/'));
    hash.update(readFileSync(path));
  }
  return hash.digest('hex').slice(0, 16);
}

function listFiles(path: string): string[] {
  return statSync(path).isDirectory()
    ? readdirSync(path).flatMap((entry) => listFiles(resolve(path, entry)))
    : [path];
}

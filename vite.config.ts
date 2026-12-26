import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import appConfig from './app.config.json';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'app-name',
      transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', appConfig.name),
    },
  ],
  build: {
    // Bundled into the iOS app as the folder "web" (project.yml).
    outDir: 'dist/web',
    target: 'safari17',
  },
});

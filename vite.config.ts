import { defineConfig } from 'vite';

export default defineConfig({
  // Relative paths, so the build works in any folder, such as GitHub Pages
  base: './',
  server: {
    port: 5173
  }
});

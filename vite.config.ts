import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // 这些路径在构建期会被重写或被独占锁定，纳入监听会让 chokidar
      // 抛 EBUSY 并把 dev server 整个打挂。
      ignored: [
        '**/src-tauri/**',
        '**/target/**',
        '**/dist/**',
        '**/public/ocl_resources.json',
        '**/node_modules/.cache/**',
      ],
    },
  },
});

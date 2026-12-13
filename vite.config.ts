import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { readFileSync } from 'node:fs';

// 让 UI 显示的版本号与 package.json 保持单一事实来源
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string;
};

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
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

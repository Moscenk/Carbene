import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';

// 让 UI 显示的版本号与 package.json 保持单一事实来源
const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf-8')) as {
  version: string;
};

export default defineConfig({
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [tailwindcss(), react()],
  clearScreen: false,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  build: {
    chunkSizeWarningLimit: 650,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/3dmol')) return 'vendor-3dmol';
          if (id.includes('node_modules/openchemlib')) return 'vendor-openchemlib';
          if (id.includes('node_modules/onnxruntime-web')) return 'vendor-onnx';
          if (id.includes('node_modules/react') || id.includes('node_modules/zustand')) return 'vendor-react';
          if (id.includes('node_modules/lucide-react')) return 'vendor-icons';
          if (id.includes('/src/wasm/chem_core_wasm/')) return 'chem-core-wasm';
          if (
            id.includes('/src/data/substanceEncyclopedia') ||
            id.includes('/src/data/mechanismVisualAtlas') ||
            id.includes('/src/data/templateLibrary') ||
            id.includes('/src/data/speciesRegistry') ||
            id.includes('/src/data/periodicTableData')
          ) {
            return 'chem-knowledge-data';
          }
          if (
            id.includes('/src/data/reactionKnowledgeBase') ||
            id.includes('/src/kernel/retrosynthesisEngine') ||
            id.includes('/src/kernel/universalReactionSandbox') ||
            id.includes('/src/kernel/reactionPipeline') ||
            id.includes('/src/kernel/macroLabEngine')
          ) {
            return 'chem-engines';
          }
          if (id.includes('/src/ui/settings/')) return 'ui-settings';
          return undefined;
        },
      },
    },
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

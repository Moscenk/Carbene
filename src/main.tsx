import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { ensureChemCoreWasm } from './kernel/chemCoreWasm';
import './index.css';

// 应用启动即在 Web 与 Tauri 桌面端无条件预热纯 Rust chem-core WASM，
// 确保同步图反应引擎（generateGraphReactionsWasmSync）与确定性 IUPAC 命名器零延迟就绪。
void ensureChemCoreWasm();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

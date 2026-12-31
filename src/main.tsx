import React from 'react';
import ReactDOM from 'react-dom/client';
import { App } from './App';
import { getChemRuntime } from './kernel/runtime/chemRuntime';
import { installDiagnosticLogCapture } from './services/diagnosticLog';
import './index.css';

installDiagnosticLogCapture();

// 应用启动即在 Web 与 Tauri 桌面端无条件预热复合化学运行时（Tier 0 WASM + Tier 1 Native IPC 路由）
void getChemRuntime().warmUp();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

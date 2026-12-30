import React, { useState } from 'react';
import { HelpCircle, X } from 'lucide-react';
import { useUiLocale } from '../i18n/ui';

export interface CanvasManualModalProps {
  onClose: () => void;
}

export const CanvasManualModal: React.FC<CanvasManualModalProps> = ({ onClose }) => {
  const isEn = useUiLocale() === 'en';
  const [manualTab, setManualTab] = useState<'nav' | 'rendering' | 'reaction' | 'labs' | 'workspace' | 'shortcuts'>('nav');
  const setShowShortcutsModal = (open: boolean) => {
    if (!open) onClose();
  };
  if (isEn) {
    return (
      <div
        data-layer="overlay"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        onClick={() => setShowShortcutsModal(false)}
        className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/90 shadow-2xl text-slate-200 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5 shrink-0">
            <div className="flex items-center gap-2">
              <HelpCircle className="w-4 h-4 cb-text-accent" />
              <h2 className="text-sm font-semibold text-slate-100">User Manual</h2>
              <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.6.2'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setShowShortcutsModal(false)}
              className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-100"
              title="Close (Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-800 bg-slate-950/50 shrink-0 overflow-x-auto text-xs">
            {(
              [
                { id: 'nav', label: '1. Navigation & Controls' },
                { id: 'rendering', label: '2. Display & Rendering' },
                { id: 'reaction', label: '3. Molecules & Reactions' },
                { id: 'labs', label: '4. Labs & Nuclear Chem' },
                { id: 'workspace', label: '5. Panels & Themes' },
                { id: 'shortcuts', label: '6. Shortcuts' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setManualTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                  manualTab === tab.id
                    ? 'cb-bg-accent-soft cb-text-accent border cb-border-accent-soft'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto p-5 text-xs space-y-4">
            {manualTab === 'nav' && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                    <div className="w-full text-[11px] font-semibold cb-text-accent mb-2">Diagram: Move Mode (M) 8-Octant Roaming</div>
                    <svg viewBox="0 0 280 156" className="w-full max-w-[280px] h-auto" aria-label="8-octant roaming">
                      <rect x="6" y="6" width="268" height="144" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      <line x1="140" y1="10" x2="140" y2="146" stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                      <line x1="12" y1="78" x2="268" y2="78" stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                      <circle cx="140" cy="78" r="54" fill="none" stroke="#0284c7" strokeOpacity="0.3" strokeDasharray="4 3" />
                      <circle cx="140" cy="78" r="20" fill="#f1f5f9" stroke="#64748b" strokeWidth="1.2" />
                      <text x="140" y="81" textAnchor="middle" fill="#475569" fontSize="8" fontWeight="600">Deadzone</text>
                      <path d="M140 50 L140 24 M135 30 L140 23 L145 30" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M140 106 L140 132 M135 126 L140 133 L145 126" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M112 78 L80 78 M86 73 L79 78 L86 83" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      <path d="M168 78 L200 78 M194 73 L201 78 L194 83" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                      <circle cx="216" cy="40" r="5" fill="#d97706" />
                      <text x="216" y="28" textAnchor="middle" fill="#b45309" fontSize="8.5" fontWeight="600">Hold Left</text>
                      <text x="234" y="56" textAnchor="middle" fill="#64748b" fontSize="7.5">Faster Further</text>
                    </svg>
                  </div>
                  <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                    <div className="w-full text-[11px] font-semibold cb-text-success mb-2">Diagram: Right-Click Center / Hold Bird&apos;s-Eye</div>
                    <svg viewBox="0 0 280 156" className="w-full max-w-[280px] h-auto" aria-label="Right click teleport and bird eye">
                      <rect x="6" y="6" width="268" height="144" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      <text x="18" y="25" fill="#047857" fontSize="9" fontWeight="600">Short Right-Click (&lt; 0.22s): Center Here</text>
                      <rect x="18" y="32" width="76" height="36" rx="4" fill="#f8fafc" stroke="#94a3b8" />
                      <circle cx="76" cy="48" r="4" fill="#059669" />
                      <text x="44" y="54" fill="#475569" fontSize="8">Target</text>
                      <path d="M102 50 L146 50 M140 45 L147 50 L140 55" stroke="#059669" strokeWidth="1.6" fill="none" strokeLinecap="round" />
                      <rect x="156" y="32" width="106" height="36" rx="4" fill="#ecfdf5" stroke="#059669" />
                      <circle cx="209" cy="50" r="4.5" fill="#059669" />
                      <text x="209" y="64" textAnchor="middle" fill="#065f46" fontSize="7.5" fontWeight="600">Smooth Center</text>
                      <line x1="18" y1="78" x2="262" y2="78" stroke="#e2e8f0" />
                      <text x="18" y="95" fill="#b45309" fontSize="9" fontWeight="600">Hold Right-Click (≥ 0.22s): Bird&apos;s-Eye → Land</text>
                      <rect x="18" y="102" width="84" height="38" rx="4" fill="#fffbeb" stroke="#d97706" strokeDasharray="3 2" />
                      <text x="60" y="125" textAnchor="middle" fill="#92400e" fontSize="8" fontWeight="600">Zoom Overview</text>
                      <path d="M108 121 L142 121 M136 116 L143 121 L136 126" stroke="#d97706" strokeWidth="1.5" fill="none" />
                      <rect x="148" y="102" width="114" height="38" rx="4" fill="#f0f9ff" stroke="#0284c7" />
                      <text x="205" y="125" textAnchor="middle" fill="#0369a1" fontSize="8" fontWeight="600">Release to Land at 1×</text>
                    </svg>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                    <div className="font-semibold cb-text-accent">Three Canvas Interaction Modes (Bottom-Right)</div>
                    <ul className="space-y-2 text-slate-300 leading-relaxed">
                      <li><strong className="text-slate-100">Select Mode (V):</strong> Left-click cards or reaction arrows (Shift to multi-select), drag blank space for marquee select; right/middle-drag to pan.</li>
                      <li><strong className="text-slate-100">Hand Mode (H):</strong> Left-drag pans directly, right-drag box-selects. Hold <kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono">Space</kbd> in any mode for temporary pan.</li>
                      <li><strong className="text-slate-100">Move Mode (M):</strong> Hold left-click in any of the 8 octants to roam continuously (faster farther from center).</li>
                    </ul>
                  </div>
                  <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                    <div className="font-semibold cb-text-success">Zoom, Fit &amp; Quick Navigation</div>
                    <ul className="space-y-2 text-slate-300 leading-relaxed">
                      <li><strong className="text-slate-100">Wheel Zoom:</strong> Smoothly zooms around the cursor (up to 1000%).</li>
                      <li><strong className="text-slate-100">Focus / Fit:</strong> <kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono">Shift+F</kbd> focuses selected cards; <kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono">F</kbd> fits the entire canvas.</li>
                      <li><strong className="text-slate-100">Grid &amp; Reset:</strong> Toggle dot grid with <kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono">G</kbd>; double-click zoom percentage or press <kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono">0</kbd> to reset 100%.</li>
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {manualTab === 'rendering' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-accent">Delocalized π &amp; Aromaticity Styles</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>6 Aromaticity Styles</strong>: Original, Kekulé, Robinson, Thiele, Clar, and Clar+ selectable directly in Settings.</li>
                    <li>• <strong>Exact Circular π Arcs</strong>: Inscribed solid arcs (<span className="font-mono text-slate-100">r = a − 0.10L̄</span>) with straight chord joins across concave vertices — strictly synced between 2D and 3D.</li>
                    <li>• <strong>Open-Shell Clar Diradicals</strong>: Automatically detects Chichibabin hydrocarbons and [n]acenes (n ≥ 7) with symmetric outward radical markers.</li>
                    <li>• <strong>IUPAC GR-2.3 Superatoms</strong>: 60+ contracted labels (Ph, Me, Et, OTs, Bpin, Fmoc, Mes, Dipp, Ad…) with automatic orientation mirroring.</li>
                  </ul>
                </div>
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-success">Geometry, Stereo &amp; Valence Rules</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>Unified Bond Spacing</strong>: Double/triple bonds use <span className="font-mono text-slate-100">0.10L̄</span> based on molecular mean bond length so C₆₀ never blurs.</li>
                    <li>• <strong>Halo-Free Crossings</strong>: Parallel SVG clip masks carve clean <span className="font-mono text-slate-100">stroke / 2</span> gaps behind 3D overlaps and π arcs.</li>
                    <li>• <strong>Full Stereo Annotations</strong>: Simultaneous <strong>R/S</strong>, <strong>E/Z</strong>, and helical <strong>P/M</strong> labels (auto-hidden on aromatic bonds).</li>
                    <li>• <strong>Hypervalent Main-Group Gates</strong>: Supports 14e halogens (IF₇) and 16e/18e noble gases without false octet alerts.</li>
                  </ul>
                </div>
              </div>
            )}

            {manualTab === 'reaction' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-accent">Automatic Deduction &amp; Wiring</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>Multi-Select Predict</strong>: Select 2+ reactant cards and click <strong>Predict</strong> (or drag cards together) for pure-Rust graph reaction deduction.</li>
                    <li>• <strong>Port Wiring</strong>: Drag from a card&apos;s right port to build explicit multi-step syntheses and attach catalysts or reagents.</li>
                    <li>• <strong>One-Click Bug Feedback</strong>: Found a wrong product? Click <strong>Wrong result? Report bug</strong> in the Reaction panel to submit full version, SMILES, conditions &amp; audit logs online.</li>
                  </ul>
                </div>
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-warn">Thermo, Kinetics &amp; Mechanisms</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>Unified Audit</strong>: Combines Inorganic GEM, pKa-Eq, BE-Matrix, ReactionT5v2, and GFN2-xTB with strict positive-integer stoichiometry conservation.</li>
                    <li>• <strong>Curved Arrows &amp; Energy</strong>: Step-by-step curved arrows, barrier curves, Eyring ODE kinetics, and EHT/FMO orbital diagrams.</li>
                    <li>• <strong>Hazard Warnings (Non-Blocking)</strong>: Extreme reagent incompatibilities surface clear warnings without blocking user exploration.</li>
                  </ul>
                </div>
              </div>
            )}

            {manualTab === 'labs' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-accent">Quantum, Spectra &amp; Nuclear Labs</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>Quantum &amp; Spectra</strong>: Pure-Rust EHT molecular orbitals &amp; 3D isosurfaces, HMO/FMO, VSEPR, ¹H/¹³C NMR, IR, HRMS, and CFT.</li>
                    <li>• <strong>Nuclear Chemistry Lab</strong>: AME2020/SEMF nuclide library, analytic Bateman decay chains (e.g. ¹⁹²Ir → ¹⁹²Pt + e⁻ + ν̄ₑ + γ), Segrè chart &amp; 3D subatomic particle spheres.</li>
                    <li>• <strong>ADCR, Retrosynthesis &amp; Isomers</strong>: Automated reaction discovery, 10-step retrosynthesis trees, and batch constitutional isomer enumeration.</li>
                  </ul>
                </div>
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-success">Macro Lab, Library &amp; AI</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>Macro Lab Simulator</strong>: 7 glassware apparatuses with real-time conversion, adiabatic T(t), gas evolution V(t) &amp; workup SOP.</li>
                    <li>• <strong>567K Compound DB</strong>: Fast offline SQLite (desktop) or Cloudflare D1 (web) with 4 domains, 7 roles, GHS badges &amp; favorites.</li>
                    <li>• <strong>Periodic Table &amp; Crystal Lab</strong>: 118 elements with 8 heatmaps and 4 electronegativity scales, plus .cif XRD simulation.</li>
                  </ul>
                </div>
              </div>
            )}

            {manualTab === 'workspace' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-accent">Adaptive Docks &amp; 6 Themes</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>Single / Multi Dock</strong>: Zero-gap adaptive tab strips; drag tabs to reorder or tear off as floating windows.</li>
                    <li>• <strong>6 Color Themes</strong>: Warm Stone, Cool Paper, Dark Night, Warm Cream, etc., with instant bilingual EN/ZH UI switching.</li>
                    <li>• <strong>Export Formats</strong>: `.r2c` project, ACS/Smart-SVG, Smart-PNG, MOL/SDF, LaTeX, ORCA/Gaussian/xTB/Psi4 inputs, and JSON config backup.</li>
                  </ul>
                </div>
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-success">Desktop, Mobile &amp; Web Parity</div>
                  <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                    <li>• <strong>Shared Core</strong>: Pure-Rust `chem-core` compiles identically to native desktop and WebAssembly.</li>
                    <li>• <strong>Desktop Bonus</strong>: Full offline 567K SQLite DB, local GFN2-xTB / GFN-FF / ORCA, 31+1 ONNX models, auto-update &amp; system tray.</li>
                    <li>• <strong>Web Demo</strong>: Zero install, instant Cloudflare D1 567K search and on-demand WASM/ONNX caching.</li>
                  </ul>
                </div>
              </div>
            )}

            {manualTab === 'shortcuts' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-success">Canvas &amp; View</div>
                  <ul className="space-y-1.5 text-slate-300">
                    <li className="flex justify-between gap-2"><span>Select Mode</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">V</kbd></li>
                    <li className="flex justify-between gap-2"><span>Hand Mode</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">H</kbd></li>
                    <li className="flex justify-between gap-2"><span>Move Mode (8-Octant)</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">M</kbd></li>
                    <li className="flex justify-between gap-2"><span>Auto Layout</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">L</kbd></li>
                    <li className="flex justify-between gap-2"><span>Fit All / Focus Selection</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">F / Shift+F</kbd></li>
                    <li className="flex justify-between gap-2"><span>Zoom In / Out / 100%</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">+ / - / 0</kbd></li>
                    <li className="flex justify-between gap-2"><span>Toggle Grid</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">G</kbd></li>
                    <li className="flex justify-between gap-2"><span>Open / Close Manual</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">?</kbd></li>
                  </ul>
                </div>
                <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                  <div className="font-semibold cb-text-warn">Edit &amp; Global</div>
                  <ul className="space-y-1.5 text-slate-300">
                    <li className="flex justify-between gap-2"><span>Command Palette</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+K</kbd></li>
                    <li className="flex justify-between gap-2"><span>Undo / Redo</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+Z / Ctrl+Y</kbd></li>
                    <li className="flex justify-between gap-2"><span>Select All</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+A</kbd></li>
                    <li className="flex justify-between gap-2"><span>Duplicate Selection</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+D</kbd></li>
                    <li className="flex justify-between gap-2"><span>Paste SMILES / MOL / CDXML</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+V</kbd></li>
                    <li className="flex justify-between gap-2"><span>Nudge / Pan (Shift faster)</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">↑ ↓ ← →</kbd></li>
                    <li className="flex justify-between gap-2"><span>Close Modal / Deselect</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Esc</kbd></li>
                    <li className="flex justify-between gap-2"><span>Delete Selected</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Delete</kbd></li>
                  </ul>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  }
  return (
        <div
          data-layer="overlay"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          onClick={() => setShowShortcutsModal(false)}
          className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[86vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-700/90 shadow-2xl text-slate-200 overflow-hidden"
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5 shrink-0">
              <div className="flex items-center gap-2">
                <HelpCircle className="w-4 h-4 cb-text-accent" />
                <h2 className="text-sm font-semibold text-slate-100">使用说明文档</h2>
                <span className="text-[11px] px-2 py-0.5 rounded bg-slate-800 text-slate-400">
                  v{typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.0'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowShortcutsModal(false)}
                className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-100"
                title="关闭（Esc）"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* 分类目录栏 */}
            <div className="flex items-center gap-1.5 px-5 py-2.5 border-b border-slate-800 bg-slate-950/50 shrink-0 overflow-x-auto text-xs">
              {(
                [
                  { id: 'nav', label: '1. 画布导航与操控' },
                  { id: 'rendering', label: '2. 图面显示与渲染规则' },
                  { id: 'reaction', label: '3. 分子与反应推演' },
                  { id: 'labs', label: '4. 专业实验室与核化学' },
                  { id: 'workspace', label: '5. 组件、外观与多端' },
                  { id: 'shortcuts', label: '6. 快捷键速查' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setManualTab(tab.id)}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors whitespace-nowrap ${
                    manualTab === tab.id
                      ? 'cb-bg-accent-soft cb-text-accent border cb-border-accent-soft'
                      : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 border border-transparent'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-5 text-xs space-y-4">
              {manualTab === 'nav' && (
                <div className="space-y-4">
                  {/* 图解区：八象限漫游 + 右键瞬移/鸟瞰（浅色清晰图解） */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-accent mb-2">图解：移动模式（M）八象限持续漫游</div>
                      <svg viewBox="0 0 280 156" className="w-full max-w-[280px] h-auto" aria-label="八象限持续漫游示意图">
                        <rect x="6" y="6" width="268" height="144" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                        {/* 8 象限分割线 */}
                        <line x1="140" y1="10" x2="140" y2="146" stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                        <line x1="12" y1="78" x2="268" y2="78" stroke="#cbd5e1" strokeDasharray="3 3" strokeWidth="1" />
                        <line x1="72" y1="10" x2="208" y2="146" stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth="1" />
                        <line x1="208" y1="10" x2="72" y2="146" stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth="1" />
                        {/* 速度外圈与中心静止死区 */}
                        <circle cx="140" cy="78" r="54" fill="none" stroke="#0284c7" strokeOpacity="0.3" strokeDasharray="4 3" />
                        <circle cx="140" cy="78" r="20" fill="#f1f5f9" stroke="#64748b" strokeWidth="1.2" />
                        <text x="140" y="81" textAnchor="middle" fill="#475569" fontSize="9" fontWeight="600">静止区</text>
                        {/* 8 个方向箭头 */}
                        <path d="M140 50 L140 24 M135 30 L140 23 L145 30" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M140 106 L140 132 M135 126 L140 133 L145 126" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M112 78 L80 78 M86 73 L79 78 L86 83" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M168 78 L200 78 M194 73 L201 78 L194 83" stroke="#0284c7" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                        <path d="M120 58 L98 36 M98 44 L97 35 L106 36" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        <path d="M160 58 L182 36 M174 36 L183 35 L182 44" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        <path d="M120 98 L98 120 M106 120 L97 121 L98 112" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        <path d="M160 98 L182 120 M182 112 L183 121 L174 120" stroke="#ea580c" strokeWidth="1.4" fill="none" strokeLinecap="round" />
                        {/* 高亮按住光标示例 */}
                        <circle cx="216" cy="40" r="5" fill="#d97706" />
                        <text x="216" y="28" textAnchor="middle" fill="#b45309" fontSize="9" fontWeight="600">按住左键</text>
                        <text x="234" y="56" textAnchor="middle" fill="#64748b" fontSize="8">越远越快</text>
                      </svg>
                    </div>

                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-success mb-2">图解：移动模式右键短按瞬移 / 长按鸟瞰</div>
                      <svg viewBox="0 0 280 156" className="w-full max-w-[280px] h-auto" aria-label="右键短按瞬移与长按鸟瞰示意图">
                        <rect x="6" y="6" width="268" height="144" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                        {/* 上半：短按瞬移 */}
                        <text x="18" y="25" fill="#047857" fontSize="9.5" fontWeight="600">短按右键 (&lt; 0.22s)：瞬移居中</text>
                        <rect x="18" y="32" width="76" height="36" rx="4" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1" />
                        <circle cx="76" cy="48" r="4" fill="#059669" />
                        <text x="44" y="54" fill="#475569" fontSize="8">点击目标</text>
                        <path d="M102 50 L146 50 M140 45 L147 50 L140 55" stroke="#059669" strokeWidth="1.6" fill="none" strokeLinecap="round" />
                        <rect x="156" y="32" width="106" height="36" rx="4" fill="#ecfdf5" stroke="#059669" strokeWidth="1.2" />
                        <circle cx="209" cy="50" r="4.5" fill="#059669" />
                        <line x1="199" y1="50" x2="219" y2="50" stroke="#059669" strokeOpacity="0.45" />
                        <line x1="209" y1="40" x2="209" y2="60" stroke="#059669" strokeOpacity="0.45" />
                        <text x="209" y="64" textAnchor="middle" fill="#065f46" fontSize="8" fontWeight="600">平滑居中</text>

                        {/* 下半：长按鸟瞰 */}
                        <line x1="18" y1="78" x2="262" y2="78" stroke="#e2e8f0" strokeWidth="1" />
                        <text x="18" y="95" fill="#b45309" fontSize="9.5" fontWeight="600">长按右键 (≥ 0.22s)：全局鸟瞰 → 松开着陆</text>
                        <rect x="18" y="102" width="66" height="38" rx="4" fill="#fffbeb" stroke="#d97706" strokeDasharray="3 2" strokeWidth="1.2" />
                        <rect x="26" y="110" width="14" height="9" rx="1.5" fill="#cbd5e1" />
                        <rect x="46" y="122" width="14" height="9" rx="1.5" fill="#cbd5e1" />
                        <rect x="58" y="108" width="14" height="9" rx="1.5" fill="#f59e0b" fillOpacity="0.3" stroke="#d97706" strokeWidth="0.9" />
                        <text x="51" y="137" textAnchor="middle" fill="#92400e" fontSize="7.5" fontWeight="600">缩小全景</text>
                        <path d="M90 121 L122 121 M116 116 L123 121 L116 126" stroke="#d97706" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                        <rect x="128" y="102" width="56" height="38" rx="4" fill="#f8fafc" stroke="#94a3b8" strokeWidth="1" />
                        <circle cx="156" cy="118" r="7" fill="none" stroke="#d97706" strokeWidth="1.2" />
                        <circle cx="156" cy="118" r="2" fill="#d97706" />
                        <text x="156" y="136" textAnchor="middle" fill="#334155" fontSize="7.5">移动瞄准</text>
                        <path d="M190 121 L212 121 M206 116 L213 121 L206 126" stroke="#0284c7" strokeWidth="1.5" fill="none" strokeLinecap="round" />
                        <rect x="218" y="102" width="44" height="38" rx="4" fill="#f0f9ff" stroke="#0284c7" strokeWidth="1.2" />
                        <rect x="228" y="112" width="24" height="14" rx="2" fill="#0284c7" fillOpacity="0.18" stroke="#0284c7" strokeWidth="1" />
                        <text x="240" y="136" textAnchor="middle" fill="#0369a1" fontSize="7.5" fontWeight="600">原倍着陆</text>
                      </svg>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">三种画布操控模式（右下角切换）</div>
                      <ul className="space-y-2 text-slate-300 leading-relaxed">
                        <li>
                          <span className="font-semibold text-slate-100">选择模式（V）：</span>
                          左键单击选中分子卡片或直接单击反应箭头/标签选中反应（Shift 加选），左键拖拽空白处矩形框选；右键或中键拖拽平移画布。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">拖动模式（H）：</span>
                          左键像抓手一样直接拖动画布，右键拉框多选；在任意模式下按住 <kbd className="px-1 py-0.5 rounded bg-slate-800 font-mono">Space</kbd> 亦可临时抓手拖动。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">移动模式（M）：</span>
                          以画布中心划分为上下左右与 4 个 45° 斜角共 8 个象限，鼠标移入任意象限并<strong>按住左键</strong>即可持续朝该方向漫游（离中心越远速度越快）。
                        </li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">移动模式右键专属定位（瞬移 + 鸟瞰）</div>
                      <ul className="space-y-2 text-slate-300 leading-relaxed">
                        <li>
                          <span className="font-semibold text-slate-100">右键短按（瞬移）：</span>
                          在移动模式下轻点鼠标右键，画布视口立刻平滑居中定位到所点击的位置。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">右键长按（鸟瞰着陆）：</span>
                          按住鼠标右键约 0.22 秒进入全局鸟瞰缩放，移动光标瞄准任意目标区域，松开右键即恢复原缩放并精准着陆到光标所指位置。
                        </li>
                        <li>
                          <span className="font-semibold text-slate-100">缩放与视图辅助：</span>
                          滚轮以光标为中心缩放；右下角依次提供聚焦选中（Shift+F）、适应全部（F）、背景网格开关（G），以及缩小（-）、放大（+）与可单击直编的比例显示（双击或按 0 重置 100%）。
                        </li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'rendering' && (
                <div className="space-y-4">
                  {/* 图解区：大 π 键/锯齿链/Clar 与 无 Halo 断口/孤对避让 */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-accent mb-2">
                        图解：离域大 π 键、开放锯齿链直连与 Clar 规则
                      </div>
                      <svg viewBox="0 0 280 148" className="w-full max-w-[280px] h-auto" aria-label="大π键与Clar渲染规则示意图">
                        <rect x="4" y="4" width="272" height="140" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                        {/* 左上：萘 Clar 迁移箭头（1:1 虚实比） */}
                        <polygon points="32,36 52,24 72,36 72,58 52,70 32,58" fill="none" stroke="#181715" strokeWidth="2" strokeLinejoin="round" />
                        <polygon points="72,36 92,24 112,36 112,58 92,70 72,58" fill="none" stroke="#181715" strokeWidth="2" strokeLinejoin="round" />
                        <circle cx="52" cy="47" r="11.5" fill="none" stroke="#181715" strokeWidth="2" />
                        <line x1="65" y1="47" x2="90" y2="47" stroke="#181715" strokeWidth="2" strokeDasharray="3.6 3.6" strokeLinecap="butt" />
                        <polygon points="90,43.5 97,47 90,50.5" fill="#181715" />
                        <text x="72" y="86" textAnchor="middle" fill="#475569" fontSize="8.5" fontWeight="600">纯实线内切圆 + 1:1 Clar 迁移箭头</text>

                        {/* 右上：开壳自由基红点外向对称避键 */}
                        <line x1="178" y1="48" x2="156" y2="35" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="178" y1="48" x2="200" y2="35" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="178" y1="48" x2="178" y2="73" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <circle cx="178" cy="36" r="3.4" fill="#dc2626" />
                        <line x1="238" y1="48" x2="216" y2="61" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="238" y1="48" x2="260" y2="61" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <line x1="238" y1="48" x2="238" y2="23" stroke="#181715" strokeWidth="2" strokeLinecap="round" />
                        <circle cx="238" cy="60" r="3.4" fill="#dc2626" />
                        <text x="208" y="86" textAnchor="middle" fill="#b91c1c" fontSize="8.5" fontWeight="600">开壳双自由基 · 外向对称避键</text>

                        {/* 下半：开放锯齿链完整内切圆弧 + 直线段直连 */}
                        <line x1="14" y1="95" x2="266" y2="95" stroke="#e2e8f0" strokeWidth="1" />
                        <polyline points="32,126 62,109 92,126 122,109 152,126 182,109 212,126" fill="none" stroke="#181715" strokeWidth="2" strokeLinejoin="round" />
                        <path d="M 48 111 A 14 14 0 0 1 76 111 L 108 111 A 14 14 0 0 1 136 111 L 168 111 A 14 14 0 0 1 196 111" fill="none" stroke="#1446A0" strokeWidth="2" strokeLinecap="round" />
                        <text x="140" y="139" textAnchor="middle" fill="#1446A0" fontSize="8.5" fontWeight="600">开放锯齿离域链：完整内切圆弧 + 相邻弧端直线直连</text>
                      </svg>
                    </div>

                    <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3 flex flex-col items-center">
                      <div className="w-full text-[11px] font-semibold cb-text-success mb-2">
                        图解：无 Halo 平行交叉断口、紧凑孤对与超价门控
                      </div>
                      <div className="w-full rounded-lg bg-white border border-slate-300 px-2 py-2 flex flex-col items-center">
                        <svg viewBox="0 0 280 94" className="w-full max-w-[280px] h-auto" aria-label="交叉断口与孤对电子规则示意图">
                          {/* 左：无 Halo 平行交叉断口 */}
                          <line x1="24" y1="68" x2="51" y2="47" stroke="#181715" strokeWidth="2.4" strokeLinecap="butt" />
                          <line x1="63" y1="38" x2="90" y2="17" stroke="#181715" strokeWidth="2.4" strokeLinecap="butt" />
                          <line x1="28" y1="20" x2="86" y2="66" stroke="#181715" strokeWidth="2.4" strokeLinecap="round" />
                          <text x="57" y="84" textAnchor="middle" fill="#047857" fontSize="8.5" fontWeight="600">无 Halo 平行断口 (s/2)</text>

                          {/* 中：35Cl- 8e 紧凑成对避让质量数 */}
                          <text x="131" y="34" fill="#181715" fontSize="8.5" fontWeight="700">35</text>
                          <text x="148" y="49" textAnchor="middle" fill="#059669" fontSize="15" fontWeight="700">Cl</text>
                          <circle cx="144" cy="27" r="1.8" fill="#1d4ed8" />
                          <circle cx="152" cy="27" r="1.8" fill="#1d4ed8" />
                          <circle cx="144" cy="59" r="1.8" fill="#1d4ed8" />
                          <circle cx="152" cy="59" r="1.8" fill="#1d4ed8" />
                          <circle cx="164" cy="40" r="1.8" fill="#1d4ed8" />
                          <circle cx="164" cy="48" r="1.8" fill="#1d4ed8" />
                          <circle cx="132" cy="48" r="1.8" fill="#1d4ed8" />
                          <circle cx="136" cy="54" r="1.8" fill="#1d4ed8" />
                          <text x="148" y="84" textAnchor="middle" fill="#1d4ed8" fontSize="8.5" fontWeight="600">8e 紧凑成对避质量数</text>

                          {/* 右：全维立体标注 R/S & E/Z & P/M */}
                          <rect x="196" y="20" width="66" height="48" rx="6" fill="#f8fafc" stroke="#cbd5e1" />
                          <text x="229" y="39" textAnchor="middle" fill="#b45309" fontSize="11" fontWeight="700">(R) · (E)</text>
                          <text x="229" y="57" textAnchor="middle" fill="#7c3aed" fontSize="11" fontWeight="700">(P) / (M)</text>
                          <text x="229" y="84" textAnchor="middle" fill="#6d28d9" fontSize="8.5" fontWeight="600">全维立体同步标注</text>
                        </svg>
                        <div className="mt-1.5 w-full border-t border-slate-200 pt-1.5 text-center space-y-0.5 text-[10px] leading-snug">
                          <div className="text-slate-900 font-semibold">
                            全分子平均显示键长基准 L̄：多键间距 = 0.10 L̄ · 内切圆半径 r = a − 0.10 L̄
                          </div>
                          <div className="text-slate-600">
                            富勒烯 C₆₀ 零短双键粘连 · 主族扩壳阈值（卤素 14e / 稀有气体 16e–18e）确保 IF₇ 零误报
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">离域大 π 键与 Clar 芳香性引擎</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>统一纯实线内切圆/圆弧</strong>：芳香环与离域体系采用与化学键等宽的纯实线内切圆（1.0 px 标准态半径 <span className="font-mono text-slate-100">r = a − 0.10L̄</span>，随线宽等比联动），并可通过底部「绘图参数」或设置中心 <strong>粗细倍率（0.5×–2.0×，默认标准 1.0× = 1.0 px）</strong> 联动缩放（同一倍率同时缩放图面键距、字体/标注与键宽）。</li>
                        <li>• <strong>开放锯齿离域链</strong>：如 <span className="font-mono text-slate-100">CH₂CH=CHCH=CHCH=CH₂⁺</span>，每个凹拐点保留完整内切圆弧，相邻圆弧端点直接以单条直线段连接，无延长切线与多余折角。</li>
                        <li>• <strong>Clar 迁移箭头与开壳双自由基</strong>：稠环多解迁移以严格 <strong>1:1 虚实比</strong>带箭头虚线表示；基于 Tarjan 桥边与苯系二分图第一性原理识别齐齐巴宾烃、并七苯（n ≥ 7）等开壳双自由基，红点沿相对分子质心最朝外的最大键角平分线对称放置，富勒烯零误报。</li>
                        <li>• <strong>2D / 3D 一键芳香化 (Π)</strong>：在 2D/3D 编辑器中框选多条共轭键并点击「一键芳香化(Π)」，可手动构建自定义大 π 键并自动同步至 3D 视口芳香圆环。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">几何排版、立体标注与价态诊断规则</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>平均显示键长基准（L̄）</strong>：所有双键/三键间距统一按全分子平均显示键长 <span className="font-mono text-slate-100">0.10L̄</span> 计算，确保富勒烯 Schlegel 投影内外圈双键均匀清晰、零粘连。</li>
                        <li>• <strong>无 Halo 平行交叉断口</strong>：三维立体交叉键与背景离域弧采用 SVG 平行裁剪遮罩，单侧垂直留白恒为 <span className="font-mono text-slate-100">baseStroke / 2</span>，彻底消除白边与斜切锯齿。</li>
                        <li>• <strong>紧凑孤对电子与金属 * 脚注</strong>：4e/6e/8e 孤对电子两两紧凑成对排布并自动避让左上角质量数角标；过渡金属配合物在开启孤对显示时以紧致 <span className="font-mono text-slate-100">*</span> 提示 d 电子与配位环境。</li>
                        <li>• <strong>全维立体标注与主族超价门控</strong>：无互斥同时标注四面体手性 <strong>R/S</strong>、双键几何 <strong>E/Z</strong> 与螺烯螺旋手性 <strong>P/M</strong>；第 3+ 周期主族超价阈值支持卤素 <strong>14e</strong>（如 <span className="font-mono text-slate-100">IF₇</span>）与稀有气体 <strong>16e/18e</strong>，消除闭壳超价误报。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'reaction' && (
                <div className="space-y-4">
                  {/* 图解区：碰撞自动推演 vs 端口拉线建步骤（浅色清晰图解） */}
                  <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
                    <div className="text-[11px] font-semibold cb-text-accent mb-2">图解：两种核心反应推演方式</div>
                    <svg viewBox="0 0 580 124" className="w-full h-auto" aria-label="碰撞混合与端口拉线反应示意图">
                      <rect x="4" y="4" width="276" height="116" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      <text x="16" y="22" fill="#0369a1" fontSize="10" fontWeight="600">方式 A：拖拽分子卡片碰撞 / 框选 → 自动推演</text>
                      <rect x="20" y="38" width="66" height="44" rx="5" fill="#f8fafc" stroke="#94a3b8" />
                      <text x="53" y="64" textAnchor="middle" fill="#0f172a" fontSize="10" fontWeight="600">苯 C₆H₆</text>
                      <path d="M92 60 L124 60 M118 55 L125 60 L118 65" stroke="#0284c7" strokeWidth="1.6" fill="none" strokeDasharray="3 2" />
                      <rect x="130" y="38" width="66" height="44" rx="5" fill="#f0f9ff" stroke="#0284c7" strokeWidth="1.4" />
                      <text x="163" y="64" textAnchor="middle" fill="#0369a1" fontSize="10" fontWeight="600">液溴 Br₂</text>
                      <path d="M202 60 L220 60 M215 56 L221 60 L215 64" stroke="#059669" strokeWidth="1.6" fill="none" />
                      <rect x="224" y="38" width="46" height="44" rx="5" fill="#ecfdf5" stroke="#059669" />
                      <text x="247" y="57" textAnchor="middle" fill="#065f46" fontSize="9" fontWeight="600">溴苯</text>
                      <text x="247" y="71" textAnchor="middle" fill="#047857" fontSize="8">+ HBr</text>
                      <text x="142" y="106" textAnchor="middle" fill="#475569" fontSize="8.5">亦支持框选 ≥2 张卡片后，点击顶部「自动推演」</text>

                      <rect x="300" y="4" width="276" height="116" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      <text x="312" y="22" fill="#b45309" fontSize="10" fontWeight="600">方式 B：右侧端口拉线 → 建立显式合成步骤</text>
                      <rect x="316" y="44" width="68" height="42" rx="5" fill="#f8fafc" stroke="#94a3b8" />
                      <text x="350" y="69" textAnchor="middle" fill="#0f172a" fontSize="10">底物 A</text>
                      <circle cx="384" cy="65" r="4.5" fill="#d97706" />
                      <line x1="389" y1="65" x2="482" y2="65" stroke="#d97706" strokeWidth="1.8" />
                      <polygon points="482,60 492,65 482,70" fill="#d97706" />
                      <rect x="406" y="32" width="64" height="20" rx="4" fill="#fffbeb" stroke="#d97706" strokeWidth="0.9" />
                      <text x="438" y="45" textAnchor="middle" fill="#92400e" fontSize="8.5" fontWeight="600">催化剂 / Δ</text>
                      <text x="438" y="81" textAnchor="middle" fill="#475569" fontSize="8">ΔG · ΔG‡ · 配平</text>
                      <rect x="494" y="44" width="68" height="42" rx="5" fill="#ecfdf5" stroke="#059669" />
                      <text x="528" y="69" textAnchor="middle" fill="#065f46" fontSize="10">产物 B</text>
                      <text x="438" y="106" textAnchor="middle" fill="#475569" fontSize="8.5">单击反应箭头直接选中；拖物质到箭头可加共反应物</text>
                    </svg>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">分子编辑与反应连线</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>双击分子卡片</strong>：进入 2D 结构编辑器绘制或修改原子、键级、手性与电荷。</li>
                        <li>• <strong>拖拽碰撞 / 框选推演</strong>：将一个分子拖到另一卡片上，或框选 ≥2 张卡片点击「自动推演」，支持多步级联反应（如 Fe + Br₂ → FeBr₃ 催化苯溴代）。</li>
                        <li>• <strong>直接单击反应选中</strong>：点击反应箭头或条件标签直接打开反应详情面板，支持「简洁 / 完整」双模式切换与「重算 ΔG」。</li>
                        <li>• <strong>角标计量数与恢复足量</strong>：点击卡片角标切换 ×n / 过量 / 足量；右下角 <span className="font-mono text-slate-100">∞</span> 按钮一键恢复全部物质为足量，天平按钮一键配平已绘制反应。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-warn">机理步骤、热力学与条件沙盒</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>机理与弯箭头</strong>：反应详情页可展开逐基元步骤、弯箭头电子流及关键中间体（如 Wheland σ-络合物），点击中间体即可在多功能查看器中查看独立 2D/3D 构型。</li>
                        <li>• <strong>能垒剖面与实时热力学</strong>：自动按 ΔG 正负绘制反应坐标能垒剖面，结合无机 GEM / 键能 / 离线 xTB 估算 ΔG 与 ΔG‡，支持一键进入「宏观实验」仿真。</li>
                        <li>• <strong>级联重算</strong>：上游物质、浓度（如稀酸/浓酸）或计量数变化时，点击右上角「全路线待重算」按拓扑序同步全部下游产物。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'labs' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">量子、波谱与结构实验室</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>量子与波谱计算</strong>：内置休克尔分子轨道（HMO/FMO）、杂化与 VSEPR 分析（自动识别单原子离子、端基原子及含氧酸根/羧酸根共振等价）、氢原子波函数、¹H/¹³C NMR 与 IR/HRMS 预测、无机晶体场（CFT）及热力学/酸碱滴定计算。</li>
                        <li>• <strong>多功能查看器（3D 与物性）</strong>：实时生成 MMFF94s 3D 构象、VdW/ESP 表面、分子轨道叠加；桌面端支持调用本地 GFN2-xTB / GFN-FF 几何优化与福井指数计算。</li>
                        <li>• <strong>核化学实验室</strong>：内置 AME2020/SEMF 核素库与解析 Bateman 动力学曲线，支持不限步数的完整多步衰变链（含 <strong>¹⁹²Ir</strong> 等工业/医学源与真实 <strong>γ 光子</strong> 产物卡片）、简洁红色单线核反应箭头，以及 <strong>e⁻ / ν̄ₑ / γ</strong> 无伪氢独立 3D 亚原子粒子球。</li>
                        <li>• <strong>晶体、相图与异构体</strong>：支持常见晶体晶胞 3D 浏览、单/双组分相图交互、同分异构体生成与逆合成多步路线规划。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">物质库、草稿纸与 AI 辅助</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>添加物质与物质百科</strong>：在「添加物质到画布」中单击任意卡片可展开完整物性、用途、GHS 警示与 SMILES；稀硫酸/浓硫酸、稀硝酸/浓硝酸、稀盐酸/浓盐酸均已独立收录以便精准推演。</li>
                        <li>• <strong>元素周期表与宏观实验</strong>：查看完整 118 种元素周期律与电子排布；在「宏观实验」中模拟试管/烧瓶色变、沉淀与气体产率曲线。</li>
                        <li>• <strong>自由草稿纸（单页融合）</strong>：同一草稿页内同时支持画笔/直线/贝塞尔曲线/箭头/形状/橡皮擦/取色器绘图、可拖拽文字便签、直接从画布拖入分子卡片副本，以及粘贴/导入截图贴图。</li>
                        <li>• <strong>OCSR 识图与 AI Copilot</strong>：支持拍照/截图识别结构式；AI 助手支持「安全模式」与「完全权限」（红色标识），可查阅或按指令编辑画布。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'workspace' && (
                <div className="space-y-4">
                  {/* 图解区：工作台三区布局地图（浅色清晰图解） */}
                  <div className="rounded-xl bg-slate-950/80 border border-slate-800 p-3">
                    <div className="text-[11px] font-semibold cb-text-success mb-2">图解：工作台三区布局导览</div>
                    <svg viewBox="0 0 580 142" className="w-full h-auto" aria-label="工作台三区布局示意图">
                      <rect x="4" y="4" width="572" height="134" rx="8" fill="#ffffff" stroke="#cbd5e1" strokeWidth="1.2" />
                      {/* 顶栏 */}
                      <rect x="14" y="12" width="552" height="26" rx="4" fill="#f8fafc" stroke="#0284c7" strokeWidth="1" />
                      <text x="24" y="28" fill="#0f172a" fontSize="9" fontWeight="600">顶栏</text>
                      <rect x="54" y="17" width="118" height="16" rx="3" fill="#ffffff" stroke="#94a3b8" />
                      <text x="113" y="28" textAnchor="middle" fill="#64748b" fontSize="8">搜索（空格显示全部）</text>
                      <rect x="180" y="17" width="44" height="16" rx="3" fill="#fef3c7" stroke="#f59e0b" strokeWidth="0.6" />
                      <text x="202" y="28" textAnchor="middle" fill="#92400e" fontSize="8">收藏夹</text>
                      <rect x="230" y="17" width="38" height="16" rx="3" fill="#e0f2fe" stroke="#0284c7" strokeWidth="0.6" />
                      <text x="249" y="28" textAnchor="middle" fill="#0369a1" fontSize="8">组件</text>
                      <rect x="274" y="17" width="44" height="16" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="0.6" />
                      <text x="296" y="28" textAnchor="middle" fill="#334155" fontSize="8">工具箱</text>
                      <rect x="410" y="17" width="40" height="16" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="0.6" />
                      <text x="430" y="28" textAnchor="middle" fill="#334155" fontSize="8">保存</text>
                      <rect x="456" y="17" width="40" height="16" rx="3" fill="#f1f5f9" stroke="#cbd5e1" strokeWidth="0.6" />
                      <text x="476" y="28" textAnchor="middle" fill="#334155" fontSize="8">导出</text>
                      <rect x="502" y="17" width="56" height="16" rx="3" fill="#ccfbf1" stroke="#0d9488" strokeWidth="0.8" />
                      <text x="530" y="28" textAnchor="middle" fill="#115e59" fontSize="8" fontWeight="600">⚙ 设置</text>

                      {/* 中央无限画布 */}
                      <rect x="14" y="44" width="552" height="54" rx="4" fill="#fafaf9" stroke="#cbd5e1" strokeDasharray="4 3" />
                      <text x="290" y="74" textAnchor="middle" fill="#475569" fontSize="10">无限反应画布（分子卡片 · 反应箭头 · 计量配平 · 机理展开）</text>

                      {/* 左下角纯文字操作坞 */}
                      <rect x="14" y="104" width="232" height="26" rx="4" fill="#ecfdf5" stroke="#059669" strokeWidth="1" />
                      <text x="130" y="120" textAnchor="middle" fill="#065f46" fontSize="8.5" fontWeight="600">添加物质 │ 机理图谱 │ 绘图参数(含屏幕布局) │ 说明文档</text>

                      {/* 右下角操控坞 */}
                      <rect x="262" y="104" width="304" height="26" rx="4" fill="#fffbeb" stroke="#d97706" strokeWidth="1" />
                      <text x="414" y="120" textAnchor="middle" fill="#92400e" fontSize="8.5" fontWeight="600">选择·拖动·移动 │ 撤销·重做·刷新·≡ │ 聚焦·适应·网格 │ -·+·100%</text>
                    </svg>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-accent">顶栏搜索、收藏夹、组件与外观</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>搜索、结构简式直译与收藏夹</strong>：顶栏输入中文名、CAS、SMILES 或带上下标与电荷的结构简式（如 <span className="font-mono text-slate-100">CH₂CH=CHCH=CHCH=CH₂⁺</span>）即可毫秒解析上画布（输入<strong>空格</strong>显示全部候选）；点击星标 ★ 收藏常用物质，随配置文件自动持久化。</li>
                        <li>• <strong>独立「组件」开关</strong>：随时显隐多功能查看器、实验计算、草稿纸、AI 助手与批量 SDF 表；顶栏「保存 / 导出」支持 `.r2c`、SVG、PNG、ELN 实验单与配置文件导入导出。</li>
                        <li>• <strong>左下角「绘图参数」</strong>：切换 2D 原子/氢显示（智能/全展开/杂原子/全合并/自定义）、大 π 键与芳香性、粗细倍率（0.5×–2.0×，默认标准 1.0× = 1.0 px，同时缩放图面键距、字体/标注与键宽）、孤对电子、全维立体标注（R/S &amp; E/Z &amp; P/M）、氢键标注、福井热图以及<strong>屏幕布局</strong>。</li>
                      </ul>
                    </div>

                    <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                      <div className="font-semibold cb-text-success">桌面端、移动端与 Web 端差异</div>
                      <ul className="space-y-1.5 text-slate-300 leading-relaxed">
                        <li>• <strong>全端共享能力</strong>：无限画布、2D 编辑、全部规则与 WASM 反应推演、3D 构象、VSEPR/HMO/波谱/周期表/物质百科/宏观实验/草稿纸均在桌面、Android 与 Web 端一致可用。</li>
                        <li>• <strong>桌面端专属能力</strong>：本地 GFN2-xTB / GFN-FF / ORCA 量子化学引擎计算、大体积本地缓存与系统原生文件读写。</li>
                        <li>• <strong>Web 端增强</strong>：免安装即开即用，支持云端 56 万物质库毫秒检索与按需缓存轻量化 ONNX 化学模型。</li>
                      </ul>
                    </div>
                  </div>
                </div>
              )}

              {manualTab === 'shortcuts' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                    <div className="font-semibold cb-text-success">画布与视图快捷键</div>
                    <ul className="space-y-1.5 text-slate-300">
                      <li className="flex justify-between gap-2"><span>选择模式</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">V</kbd></li>
                      <li className="flex justify-between gap-2"><span>拖动模式（抓手）</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">H</kbd></li>
                      <li className="flex justify-between gap-2"><span>移动模式（八象限漫游）</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">M</kbd></li>
                      <li className="flex justify-between gap-2"><span>自动排版并适配视口</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">L</kbd></li>
                      <li className="flex justify-between gap-2"><span>适应全部 / 聚焦选中</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">F / Shift+F</kbd></li>
                      <li className="flex justify-between gap-2"><span>放大/缩小/100%</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">+ / - / 0</kbd></li>
                      <li className="flex justify-between gap-2"><span>显示/隐藏背景网格</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">G</kbd></li>
                      <li className="flex justify-between gap-2"><span>打开/关闭本说明文档</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">?</kbd></li>
                    </ul>
                  </div>

                  <div className="space-y-2 rounded-xl bg-slate-950/70 border border-slate-800 p-3.5">
                    <div className="font-semibold cb-text-warn">编辑与全局快捷键</div>
                    <ul className="space-y-1.5 text-slate-300">
                      <li className="flex justify-between gap-2"><span>全局命令面板</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+K</kbd></li>
                      <li className="flex justify-between gap-2"><span>撤销 / 重做</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+Z / Ctrl+Y</kbd></li>
                      <li className="flex justify-between gap-2"><span>全选画布节点</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+A</kbd></li>
                      <li className="flex justify-between gap-2"><span>复制选中节点</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+D</kbd></li>
                      <li className="flex justify-between gap-2"><span>粘贴 SMILES / MOL / CDXML</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Ctrl+V</kbd></li>
                      <li className="flex justify-between gap-2"><span>微调坐标或移动视口（Shift 加速）</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">↑ ↓ ← →</kbd></li>
                      <li className="flex justify-between gap-2"><span>关闭当前弹窗 / 取消选中</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Esc</kbd></li>
                      <li className="flex justify-between gap-2"><span>删除选中节点</span><kbd className="px-1.5 py-0.5 rounded bg-slate-800 font-mono text-slate-200">Delete</kbd></li>
                    </ul>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
  );
};
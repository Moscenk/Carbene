export interface CapturedScreenshot {
  dataUrl: string;
  width: number;
  height: number;
  byteSize: number;
}

export function extractVisibleReportSnapshot(maxChars = 5000): string {
  if (typeof document === 'undefined') return '';
  const panel = document.querySelector<HTMLElement>('[data-feedback-report-panel="true"]');
  if (!panel) return '';
  try {
    const clone = panel.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('[data-feedback-ignore="true"]').forEach((el) => el.remove());
    const raw = (clone.innerText || clone.textContent || '')
      .replace(/\r\n/g, '\n')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .join('\n');
    return raw.length > maxChars ? `${raw.slice(0, maxChars)}\n...(truncated)` : raw;
  } catch {
    return '';
  }
}

function collectSameOriginCss(): string {
  const chunks: string[] = [];
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      const rules = sheet.cssRules;
      if (!rules) continue;
      for (const rule of Array.from(rules)) {
        chunks.push(rule.cssText);
      }
    } catch {
      // Skip cross-origin stylesheets that cannot be read
    }
  }
  return chunks.join('\n');
}

function syncFormAndCanvasState(origRoot: HTMLElement, cloneRoot: HTMLElement): void {
  const origInputs = origRoot.querySelectorAll('input, textarea, select');
  const cloneInputs = cloneRoot.querySelectorAll('input, textarea, select');
  origInputs.forEach((orig, idx) => {
    const cloned = cloneInputs[idx];
    if (!cloned) return;
    if (orig instanceof HTMLInputElement && cloned instanceof HTMLInputElement) {
      if (orig.type === 'checkbox' || orig.type === 'radio') {
        if (orig.checked) cloned.setAttribute('checked', 'checked');
        else cloned.removeAttribute('checked');
      } else {
        cloned.setAttribute('value', orig.value);
      }
    } else if (orig instanceof HTMLTextAreaElement && cloned instanceof HTMLTextAreaElement) {
      cloned.textContent = orig.value;
    } else if (orig instanceof HTMLSelectElement && cloned instanceof HTMLSelectElement) {
      const opts = cloned.querySelectorAll('option');
      opts.forEach((o, i) => {
        if (i === orig.selectedIndex) o.setAttribute('selected', 'selected');
        else o.removeAttribute('selected');
      });
    }
  });

  const origCanvases = origRoot.querySelectorAll('canvas');
  const cloneCanvases = cloneRoot.querySelectorAll('canvas');
  origCanvases.forEach((origCanvas, idx) => {
    const clonedCanvas = cloneCanvases[idx];
    if (!clonedCanvas) return;
    try {
      const dataUrl = origCanvas.toDataURL('image/png');
      const img = document.createElement('img');
      img.src = dataUrl;
      img.style.width = `${origCanvas.clientWidth || origCanvas.width}px`;
      img.style.height = `${origCanvas.clientHeight || origCanvas.height}px`;
      img.style.display = 'block';
      clonedCanvas.replaceWith(img);
    } catch {
      // Tainted WebGL/canvas skipped safely
    }
  });
}

function sanitizeExternalImages(cloneRoot: HTMLElement): void {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  cloneRoot.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (!src || src.startsWith('data:') || src.startsWith('blob:') || src.startsWith('/') || (origin && src.startsWith(origin))) {
      return;
    }
    img.removeAttribute('src');
  });
}

export function extractVisibleCanvasSnapshot(maxChars = 2500): string {
  if (typeof document === 'undefined') return '';
  try {
    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-node-id]')).slice(0, 18);
    const lines: string[] = [];
    for (const card of cards) {
      const id = card.getAttribute('data-node-id') || '';
      const txt = (card.innerText || card.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 140);
      if (txt) lines.push(`[${id}] ${txt}`);
    }
    const out = lines.join('\n');
    return out.length > maxChars ? `${out.slice(0, maxChars)}\n...(truncated)` : out;
  } catch {
    return '';
  }
}

export async function captureAppScreenshotDataUrl(): Promise<CapturedScreenshot | { error: string }> {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return { error: '当前环境不支持截图' };
  }
  const target = (document.getElementById('root') as HTMLElement | null) || document.body;
  const width = Math.max(320, Math.min(window.innerWidth || target.clientWidth || 1280, 1920));
  const height = Math.max(240, Math.min(window.innerHeight || target.clientHeight || 800, 1200));

  try {
    const clone = target.cloneNode(true) as HTMLElement;
    syncFormAndCanvasState(target, clone);
    clone.querySelectorAll('[data-feedback-ignore="true"]').forEach((el) => el.remove());
    sanitizeExternalImages(clone);

    const rootStyle = getComputedStyle(document.documentElement);
    const bodyBg = getComputedStyle(document.body).backgroundColor || '#ffffff';
    const cssText = collectSameOriginCss();

    const wrapper = document.createElement('div');
    wrapper.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
    wrapper.setAttribute('class', document.documentElement.className);
    const themeAttr = document.documentElement.getAttribute('data-theme');
    if (themeAttr) wrapper.setAttribute('data-theme', themeAttr);
    const themeModeAttr = document.documentElement.getAttribute('data-theme-mode');
    if (themeModeAttr) wrapper.setAttribute('data-theme-mode', themeModeAttr);
    wrapper.style.width = `${width}px`;
    wrapper.style.height = `${height}px`;
    wrapper.style.overflow = 'hidden';
    wrapper.style.background = bodyBg;
    wrapper.style.fontFamily = rootStyle.fontFamily || 'sans-serif';

    const styleEl = document.createElement('style');
    styleEl.textContent = cssText;
    wrapper.appendChild(styleEl);
    wrapper.appendChild(clone);

    const serialized = new XMLSerializer().serializeToString(wrapper);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><foreignObject width="100%" height="100%">${serialized}</foreignObject></svg>`;
    const svgUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('SVG 渲染截图失败'));
      image.src = svgUrl;
    });

    const maxOutW = 1280;
    const scale = width > maxOutW ? maxOutW / width : 1;
    const outW = Math.round(width * scale);
    const outH = Math.round(height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { error: '无法创建 Canvas 上下文' };
    ctx.fillStyle = bodyBg;
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, 0, 0, outW, outH);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.72);
    if (dataUrl.length > 280000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.52);
    }
    if (dataUrl.length > 340000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.38);
    }
    return {
      dataUrl,
      width: outW,
      height: outH,
      byteSize: Math.round((dataUrl.length * 3) / 4),
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

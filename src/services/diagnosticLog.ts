export type DiagnosticLogLevel = 'info' | 'warn' | 'error';

export interface DiagnosticLogEntry {
  ts: string;
  level: DiagnosticLogLevel;
  scope: string;
  message: string;
}

const MAX_LOG_ENTRIES = 80;
const MAX_MSG_CHARS = 420;
const ringBuffer: DiagnosticLogEntry[] = [];
let installed = false;

function formatArg(arg: unknown): string {
  if (typeof arg === 'string') return arg;
  if (arg instanceof Error) return `${arg.name}: ${arg.message}`;
  try {
    return JSON.stringify(arg);
  } catch {
    return String(arg);
  }
}

function pushEntry(level: DiagnosticLogLevel, scope: string, message: string): void {
  const cleanMsg = message.replace(/\s+/g, ' ').trim().slice(0, MAX_MSG_CHARS);
  if (!cleanMsg) return;
  ringBuffer.push({
    ts: new Date().toISOString().slice(11, 23),
    level,
    scope: scope.slice(0, 32),
    message: cleanMsg,
  });
  if (ringBuffer.length > MAX_LOG_ENTRIES) {
    ringBuffer.splice(0, ringBuffer.length - MAX_LOG_ENTRIES);
  }
}

export function recordDiagnosticLog(
  scope: string,
  message: string,
  data?: Record<string, unknown>,
  level: DiagnosticLogLevel = 'info'
): void {
  let full = message;
  if (data && Object.keys(data).length > 0) {
    try {
      full = `${message} | ${JSON.stringify(data)}`;
    } catch {
      // keep message only
    }
  }
  pushEntry(level, scope, full);
}

export function installDiagnosticLogCapture(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  const origWarn = console.warn.bind(console);
  const origError = console.error.bind(console);

  console.warn = (...args: unknown[]) => {
    try {
      pushEntry('warn', 'console.warn', args.map(formatArg).join(' '));
    } catch {
      // ignore
    }
    origWarn(...args);
  };

  console.error = (...args: unknown[]) => {
    try {
      pushEntry('error', 'console.error', args.map(formatArg).join(' '));
    } catch {
      // ignore
    }
    origError(...args);
  };

  window.addEventListener('error', (ev) => {
    pushEntry('error', 'window.error', `${ev.message || 'Uncaught error'} (${ev.filename || ''}:${ev.lineno || 0})`);
  });

  window.addEventListener('unhandledrejection', (ev) => {
    pushEntry('error', 'unhandledrejection', formatArg(ev.reason));
  });
}

export function getRecentDiagnosticLogs(limit = 40): DiagnosticLogEntry[] {
  return ringBuffer.slice(-Math.max(1, Math.min(limit, MAX_LOG_ENTRIES)));
}

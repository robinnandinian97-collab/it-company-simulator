import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { format } from 'node:util';

/**
 * Protokolldatei des Kerns (Windows-Release, Phase 11): Der Launcher startet den Kern ohne Konsole und setzt
 * ITCS_LOG_FILE. Ausgaben von console.log/warn/error landen dann in dieser Datei (ab 2 MB wird rotiert).
 * Muss als erstes Modul geladen werden (core/server.ts importiert es zuerst).
 */
const file = process.env.ITCS_LOG_FILE;
if (file) {
  try {
    mkdirSync(dirname(file), { recursive: true });
    if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > 2 * 1024 * 1024) renameSync(file, `${file}.1`);
  } catch {
    /* Protokoll ist optional */
  }
  const token = process.env.ITCS_TOKEN ?? '';
  const write = (level: string, args: unknown[]) => {
    try {
      let text = format(...args);
      if (token) text = text.split(token).join('***');
      appendFileSync(file, `${new Date().toISOString()} ${level} ${text}\n`);
    } catch {
      /* Protokoll ist optional */
    }
  };
  // Ohne Konsole (vom Launcher unsichtbar gestartet) können Schreibversuche auf stdout/stderr fehlschlagen –
  // das darf den Kern nicht beenden.
  process.stdout.on('error', () => {});
  process.stderr.on('error', () => {});
  process.on('uncaughtException', (err) => {
    write('E', ['Unerwarteter Fehler:', err]);
    process.exit(1);
  });
  // Nur in die Datei: Unter Windows schreibt Node synchron in Pipes – eine geerbte Ausgabe, die niemand liest,
  // würde den Kern sonst anhalten.
  for (const level of ['log', 'warn', 'error'] as const) {
    console[level] = (...args: unknown[]) => write(level === 'log' ? ' ' : level === 'warn' ? 'W' : 'E', args);
  }
}

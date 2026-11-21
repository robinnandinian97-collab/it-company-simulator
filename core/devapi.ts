import * as cheats from '@/systems/dev/cheats';
import { installGodmodeGuard } from '@/systems/dev/godmode';
import { registerDev } from './api';

/**
 * ENTWICKLERFUNKTIONEN DES SPIELKERNS (nur DEV-Version)
 *
 * Wird von core/server.ts ausschließlich so geladen:
 *     if (__ITCS_DEV__ && process.env.ITCS_BUILD === 'dev') await import('./devapi');
 * Doppelte Absicherung:
 *  1. Build: Im Release-Kern ist __ITCS_DEV__ = false – Rollup entfernt den Zweig samt diesem Modul und
 *     src/systems/dev vollständig (scripts/release-windows.mjs prüft das im fertigen server.js).
 *  2. Laufzeit: Auch ein DEV-Kern registriert die Funktionen nur, wenn er mit ITCS_BUILD=dev gestartet wurde
 *     (setzt nur der DEV-Supervisor).
 * Zusätzlich gilt wie für alle Aufrufe: nur 127.0.0.1 und nur mit dem Sitzungs-Token.
 */
const names: string[] = [];
for (const [name, fn] of Object.entries(cheats)) {
  if (typeof fn !== 'function') continue;
  registerDev(`dev/cheats.${name}`, fn as (...a: unknown[]) => unknown);
  names.push(name);
}
installGodmodeGuard();
console.log(`[Kern] ENTWICKLERKERN: ${names.length} Entwicklerfunktionen freigegeben (dev/cheats.*), Godmode-Wächter aktiv`);

export const devFunctionCount = names.length;

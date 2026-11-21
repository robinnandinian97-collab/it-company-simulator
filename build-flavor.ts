/**
 * Build-Variante (DEV / RELEASE) – gemeinsame Grundlage aller Vite-Konfigurationen.
 *
 *   ITCS_BUILD=dev       Entwicklerversion (ITCS_DEV.exe): Entwicklerkonsole (F10), Cheats, Debug-Anzeigen,
 *                        Dev-Funktionen im Spielkern („dev/cheats.*“), eigene Test-Spielstände.
 *   ITCS_BUILD=release   Spielerversion (ITCS.exe): sämtlicher Entwicklercode wird beim Bauen entfernt.
 *
 * Ohne Angabe gilt: Vite-Entwicklungsserver (vite / npm run dev) = dev, jeder Build = release. Damit kann ein
 * vergessener Parameter nie Cheats in ein Release bringen.
 *
 * Im Code steht die Variante als Konstante __ITCS_DEV__ (true/false) bzw. __ITCS_FLAVOR__ ('dev'/'release') bereit.
 * Weil es Konstanten sind, entfernt Rollup Zweige wie `if (__ITCS_DEV__) { … import('@/dev/…') }` im Release
 * vollständig – samt der dynamisch geladenen Module (geprüft in scripts/release-windows.mjs).
 */
export type Flavor = 'dev' | 'release';

export function buildFlavor(command: 'serve' | 'build'): Flavor {
  const env = (process.env.ITCS_BUILD ?? '').trim().toLowerCase();
  if (env === 'dev' || env === 'release') return env;
  if (env) throw new Error(`ITCS_BUILD=${env} ist unbekannt (erlaubt: dev, release)`);
  return command === 'serve' ? 'dev' : 'release';
}

export function flavorDefine(flavor: Flavor): Record<string, string> {
  return {
    __ITCS_DEV__: JSON.stringify(flavor === 'dev'),
    __ITCS_FLAVOR__: JSON.stringify(flavor),
  };
}

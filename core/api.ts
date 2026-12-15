import { gameStore, type GameState, type PersistedState } from '@/state/gameStore';
import { persistedKeyList, replaying, STORE_ACTION_DENY, storeFnName } from '@/net/hybrid';

/**
 * REGISTER DER AUFRUFBAREN FUNKTIONEN (Freigabeliste) des Spielkerns.
 *
 * Wird automatisch aus allen Systemmodulen unter src/systems gebildet – Name „<Pfad>.<Export>“, z. B.
 * „repair/devices.performRepair“ – plus den Store-Aktionen („store.addInventory“) und einigen Kernfunktionen
 * („core.*“). Nicht aufrufbar sind:
 *  - Module ohne Spielzustand bzw. mit Browser-/3D-Bezug (audio, save, items),
 *  - Entwicklerfunktionen (src/systems/dev) – die registriert nur der Entwicklerkern (core/devapi.ts),
 *  - Klassen und Nicht-Funktionen,
 *  - Ablaufsteuerung, die nur der Kern selbst ausführt (Simulationskette process…, check…, Uhr, Laden, neues Spiel).
 *
 * Gleiches Namensschema wie das Vite-Plugin vite.hybrid-plugin.ts (Client-Modus der Oberfläche).
 */
type Fn = (...args: unknown[]) => unknown;

const modules = import.meta.glob<Record<string, unknown>>(['/src/systems/**/*.ts', '!/src/systems/audio/**', '!/src/systems/save/**', '!/src/systems/items/**', '!/src/systems/dev/**'], { eager: true });

/** Funktionen der Simulationskette laufen ausschließlich im Kern-Takt */
const SYSTEM_DENY = /^(process[A-Z]\w*|check(Missions|Achievements|Schedule))$/;
/**
 * Funktionen der reinen Web-Version, die im Hybrid-Spiel ersetzt sind (Phase 7): Die Fahrt mit Zeitsprung
 * („travel“) springt direkt zum Kunden – mit Godot fährt man selbst (departVehicle/arriveVehicle).
 */
const HYBRID_DENY = new Set(['field/fieldservice.travel']);

const isClass = (v: unknown) => typeof v === 'function' && /^class[\s{]/.test(Function.prototype.toString.call(v));

export interface ApiEntry {
  fn: Fn;
  kind: 'system' | 'store' | 'core' | 'dev';
}
const registry = new Map<string, ApiEntry>();

for (const [path, mod] of Object.entries(modules)) {
  const module = path.replace(/^\/src\/systems\//, '').replace(/\.ts$/, '');
  for (const [name, value] of Object.entries(mod)) {
    if (typeof value !== 'function' || isClass(value) || SYSTEM_DENY.test(name) || HYBRID_DENY.has(`${module}.${name}`)) continue;
    registry.set(`${module}.${name}`, { fn: value as Fn, kind: 'system' });
  }
}
// Store-Aktionen (zur Laufzeit nachgeschlagen, damit immer die aktuelle Aktion verwendet wird)
for (const [key, value] of Object.entries(gameStore.getState())) {
  if (typeof value !== 'function' || STORE_ACTION_DENY.has(key)) continue;
  registry.set(storeFnName(key), { fn: (...a: unknown[]) => ((gameStore.getState() as unknown as Record<string, Fn>)[key])(...a), kind: 'store' });
}

/** Entwicklerfunktionen registrieren (nur core/devapi.ts im DEV-Kern; Name wie bei Systemmodulen: „dev/cheats.setMoney“) */
export function registerDev(name: string, fn: Fn): void {
  if (!__ITCS_DEV__) throw new Error('Entwicklerfunktionen gibt es nur im DEV-Kern');
  registry.set(name, { fn, kind: 'dev' });
}

/** Kernfunktionen registrieren (vom Server, z. B. core.save) */
export function registerCore(name: string, fn: Fn): void {
  registry.set(`core.${name}`, { fn, kind: 'core' });
}

registerCore('ping', () => 'pong');
/** Teilbereiche übernehmen – Rückfallweg der Oberfläche für Aufrufe mit Funktionsargument (z. B. updateLab(fn)) */
registerCore('applyState', (keys: unknown) => {
  if (!keys || typeof keys !== 'object') throw new Error('Ungültige Daten');
  const allowed = new Set<string>(persistedKeyList());
  const clean = Object.fromEntries(Object.entries(keys as object).filter(([k]) => allowed.has(k)));
  if (!Object.keys(clean).length) throw new Error('Keine gültigen Teilbereiche');
  gameStore.setState(clean as Partial<GameState>);
  return Object.keys(clean);
});
/** Testbuchung aus dem Phase-2-Prototyp (mit Betragsgrenze) */
registerCore('addTransaction', (amount: unknown, label: unknown) => {
  if (typeof amount !== 'number' || !Number.isFinite(amount) || Math.abs(amount) > 1_000_000) throw new Error('Ungültiger Betrag');
  gameStore.getState().addTransaction(amount, String(label ?? 'Buchung'), amount >= 0 ? 'income' : 'misc');
  return gameStore.getState().company.money;
});

/** Alle freigegebenen Namen (sortiert) */
export const apiNames = () => [...registry.keys()].sort();
export const hasApi = (name: string) => registry.has(name);

/** Kompatibilität Phase 2: alte Namen → neue Namen */
const ALIASES: Record<string, string> = { 'company.addTransaction': 'core.addTransaction' };

export interface CallRequest {
  fn: string;
  args?: unknown[];
  /** Zufallszahlen und Zeitstempel der Vorhersage der Oberfläche (Nachspielen, siehe src/net/hybrid.ts) */
  rand?: unknown;
  now?: unknown;
}

/** Führt einen Aufruf aus. Wirft bei unbekannter Funktion oder ungültigen Argumenten. */
export function execute(req: CallRequest): unknown {
  const name = ALIASES[req.fn] ?? req.fn;
  const entry = registry.get(name);
  if (!entry) throw new Error(`Unbekannte oder nicht freigegebene Funktion: ${req.fn}`);
  const args = Array.isArray(req.args) ? req.args : [];
  const rand = Array.isArray(req.rand) ? req.rand.filter((r): r is number => typeof r === 'number' && r >= 0 && r < 1).slice(0, 10_000) : [];
  const value = replaying(rand, typeof req.now === 'number' ? req.now : undefined, () => entry.fn(...args));
  // G5b: asynchrone Kernfunktionen (z. B. Terminal mit Pausen) – Ergebnis nach Abschluss
  if (value instanceof Promise) return value.then(toPlain);
  return toPlain(value);
}

/** Rückgabewerte JSON-tauglich machen (Funktionen/Zyklen entfallen) */
function toPlain(v: unknown): unknown {
  if (v === undefined) return null;
  try {
    return JSON.parse(JSON.stringify(v));
  } catch {
    return null;
  }
}

export type { PersistedState };

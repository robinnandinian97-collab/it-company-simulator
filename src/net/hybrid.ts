import { gameStore, type GameState, type PersistedState } from '@/state/gameStore';
import { bus } from '@/core/events';

/**
 * HYBRIDBETRIEB – gemeinsame Grundlage für die Oberfläche (Client-Modus) und den Spielkern.
 *
 * Prinzip „Vorhersage + Korrektur“ (ARCHITEKTUR_GODOT.md, Abschnitt 3.4):
 *  - Die Oberfläche führt eine Systemfunktion wie bisher lokal aus (sofortige Rückmeldung).
 *  - Hat sich dabei der gespeicherte Spielzustand geändert, wird der Aufruf an den Kern weitergeleitet – zusammen mit
 *    den dabei gezogenen Zufallszahlen und dem Zeitstempel. Der Kern spielt den Aufruf mit genau diesen Werten nach
 *    und kommt so (bei gleichem Ausgangszustand) zum selben Ergebnis, inklusive derselben IDs.
 *  - Der Kern ist verbindlich: Sein Ergebnis (Patch) überschreibt den lokalen Spiegel.
 *
 * Ohne aktiven Kern (normale Web-Version) sind alle Hüllen reine Durchreichungen.
 */

/** Oberste Schlüssel des gespeicherten Zustands (= Inhalt von snapshot()) */
let persistedKeys: (keyof PersistedState)[] | null = null;
export function persistedKeyList(): (keyof PersistedState)[] {
  persistedKeys ??= Object.keys(gameStore.getState().snapshot()) as (keyof PersistedState)[];
  return persistedKeys;
}

/** Store-Aktionen, die nie weitergeleitet bzw. vom Kern angenommen werden (Ablauf, Laden, reine Abfragen) */
export const STORE_ACTION_DENY = new Set<string>([
  'setMode',
  'setRoom',
  'snapshot',
  'hydrate',
  'newGame',
  'advanceMinutes',
  'addPlayTime',
  'updateSettings',
  'hasFlag',
  'hasUpgrade',
]);

/** Name, unter dem eine Store-Aktion im Register des Kerns steht */
export const storeFnName = (action: string) => `store.${action}`;

// ------------------------------------------------------------------ Zufall/Zeit während eines Aufrufs
/**
 * Zufallszahlen, die Ereignis- oder Store-Beobachter verbrauchen (Klänge, Oberfläche, im Kern die Simulationskette),
 * gehören nicht zum Aufruf selbst. Damit Aufzeichnung (Oberfläche) und Nachspielen (Kern) dieselbe Reihenfolge
 * sehen, werden Beobachter von der Aufzeichnung/Wiedergabe ausgenommen.
 */
let observerDepth = 0;
let installed = false;
export function installObserverGuards(): void {
  if (installed) return;
  installed = true;
  const subscribe = gameStore.subscribe;
  gameStore.subscribe = (listener) =>
    subscribe((s, p) => {
      observerDepth++;
      try {
        listener(s, p);
      } finally {
        observerDepth--;
      }
    });
  const emit = bus.emit.bind(bus);
  bus.emit = ((name: never, data: never) => {
    observerDepth++;
    try {
      emit(name, data);
    } finally {
      observerDepth--;
    }
  }) as typeof bus.emit;
}
installObserverGuards();

const realRandom = Math.random;
const realNow = Date.now;

/** Führt fn mit aufgezeichneten Zufallszahlen und eingefrorener Zeit aus */
function recording<T>(fn: () => T): { value: T; rand: number[]; now: number; error?: unknown } {
  const rand: number[] = [];
  const now = realNow();
  Math.random = () => {
    const r = realRandom();
    if (observerDepth === 0) rand.push(r);
    return r;
  };
  Date.now = () => now;
  try {
    return { value: fn(), rand, now };
  } catch (error) {
    return { value: undefined as T, rand, now, error };
  } finally {
    Math.random = realRandom;
    Date.now = realNow;
  }
}

/** Kern: führt fn mit den Zufallszahlen und der Zeit der Oberfläche aus (danach wieder echter Zufall) */
export function replaying<T>(rand: readonly number[], now: number | undefined, fn: () => T): T {
  let i = 0;
  Math.random = () => (observerDepth === 0 && i < rand.length ? rand[i++] : realRandom());
  if (typeof now === 'number' && Number.isFinite(now)) Date.now = () => now;
  try {
    return fn();
  } finally {
    Math.random = realRandom;
    Date.now = realNow;
  }
}

// ------------------------------------------------------------------ Weiterleitung (Oberfläche)
export interface ForwardedCall {
  fn: string;
  args: unknown[];
  rand: number[];
  now: number;
  /** lokal veränderte Teilbereiche (zum Abgleich) */
  changed: string[];
}
type Forwarder = (call: ForwardedCall) => void;

let forwarder: Forwarder | null = null;
let depth = 0;

/** Client-Modus ein-/ausschalten (null = normale Web-Version) */
export function setForwarder(f: Forwarder | null): void {
  forwarder = f;
}
export const hybridActive = () => forwarder !== null;

/** Nur einfache Daten (JSON-fähig) lassen sich an den Kern senden */
export function isPlainData(v: unknown, seen = 0): boolean {
  if (seen > 40) return false;
  if (v === null || v === undefined) return true;
  const t = typeof v;
  if (t === 'string' || t === 'boolean') return true;
  if (t === 'number') return Number.isFinite(v);
  if (t !== 'object') return false;
  if (Array.isArray(v)) return v.every((x) => isPlainData(x, seen + 1));
  const proto = Object.getPrototypeOf(v);
  if (proto !== Object.prototype && proto !== null) return false;
  return Object.values(v as object).every((x) => isPlainData(x, seen + 1));
}

/** Ruft fn auf; im Client-Modus wird ein zustandsändernder Aufruf der obersten Ebene an den Kern weitergeleitet */
export function invoke<T>(name: string, fn: (...a: never[]) => T, self: unknown, args: unknown[]): T {
  if (!forwarder || depth > 0) return fn.apply(self, args as never[]);
  const before = gameStore.getState();
  depth++;
  let r: ReturnType<typeof recording<T>>;
  try {
    r = recording(() => fn.apply(self, args as never[]));
  } finally {
    depth--;
  }
  const after = gameStore.getState();
  if (after !== before) {
    const changed = persistedKeyList().filter((k) => after[k] !== before[k]);
    if (changed.length) {
      if (isPlainData(args)) forwarder({ fn: name, args, rand: r.rand, now: r.now, changed });
      else {
        // Aufruf mit Funktionsargument (z. B. updateLab(fn)): stattdessen die geänderten Teilbereiche übernehmen lassen
        const keys = Object.fromEntries(changed.map((k) => [k, structuredClone(after[k])]));
        forwarder({ fn: 'core.applyState', args: [keys], rand: [], now: r.now, changed });
        console.info(`[Hybrid] ${name}: Teilbereiche übertragen (${changed.join(', ')})`);
      }
    }
  }
  if (r.error !== undefined) throw r.error;
  return r.value;
}

/** Hülle für einen Export eines Systemmoduls (vom Vite-Plugin vite.hybrid-plugin.ts eingesetzt) */
export function wrapExport<T>(module: string, name: string, value: T): T {
  if (typeof value !== 'function' || /^class[\s{]/.test(Function.prototype.toString.call(value))) return value;
  const fn = value as unknown as (...a: never[]) => unknown;
  const id = `${module}.${name}`;
  const wrapped = function (this: unknown, ...args: unknown[]) {
    return invoke(id, fn, this, args);
  };
  Object.defineProperty(wrapped, 'name', { value: name });
  return wrapped as unknown as T;
}

/** Store-Aktionen im Client-Modus umhüllen (Aufrufe aus Oberfläche/Welt wie gameStore.getState().addInventory(…)) */
export function wrapStoreActions(): void {
  const s = gameStore.getState() as unknown as Record<string, unknown>;
  const patch: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(s)) {
    if (typeof value !== 'function' || STORE_ACTION_DENY.has(key) || (value as { __hybrid?: boolean }).__hybrid) continue;
    const fn = value as (...a: never[]) => unknown;
    const w = (...args: unknown[]) => invoke(storeFnName(key), fn, undefined, args);
    (w as { __hybrid?: boolean }).__hybrid = true;
    patch[key] = w;
  }
  gameStore.setState(patch as Partial<GameState>);
}

/** Teilbereiche vom Kern in den lokalen Spiegel übernehmen (ohne Weiterleitung) */
export function applyKeys(changes: Partial<PersistedState>): void {
  const allowed = new Set<string>(persistedKeyList());
  const clean = Object.fromEntries(Object.entries(changes).filter(([k]) => allowed.has(k)));
  if (Object.keys(clean).length) gameStore.setState(clean as Partial<GameState>);
}

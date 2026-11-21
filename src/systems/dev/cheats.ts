import { gameStore, xpForLevel } from '@/state/gameStore';
import { notify } from '@/core/events';
import { HARDWARE } from '@/data/hardware';
import { COMPANY_PARKING, TOOLS, VEHICLES, type VehicleType } from '@/data/fleet';
import type { Vehicle } from '@/types/domain';

/**
 * ENTWICKLER-CHEATS (nur DEV-Version, ITCS_DEV.exe)
 *
 * Zustandsändernde Testbefehle der Entwicklerkonsole (F10). Sie laufen wie jede Systemfunktion dort, wo der
 * Spielzustand liegt: Die Oberfläche führt sie lokal aus (Vorhersage) und leitet sie an den Spielkern weiter
 * („dev/cheats.<name>“). Der Kern führt sie nur aus, wenn er als Entwicklerkern gebaut UND gestartet wurde
 * (core/devapi.ts). Im Release-Kern stehen sie nicht im Register (core/api.ts schließt src/systems/dev aus) und
 * die Oberfläche lädt dieses Modul gar nicht erst – ein Aufruf endet dort mit „nicht freigegebene Funktion“.
 *
 * Rückgabe: Text für die Konsole; Fehler werden geworfen.
 */

export const GODMODE_FLAG = 'dev-godmode';
const MAX_LEVEL = 50;
const MAX_MONEY = 1_000_000_000;

const st = () => gameStore.getState();
const num = (v: unknown, what: string): number => {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(`${what}: Zahl erwartet`);
  return n;
};
const eur = (n: number) => `${n.toLocaleString('de-DE', { maximumFractionDigits: 2 })} €`;

/** Kapital auf einen Wert setzen (als Buchung „Entwicklerkonsole“, damit die Buchhaltung stimmt) */
export function setMoney(amount: unknown): string {
  const target = Math.max(-MAX_MONEY, Math.min(MAX_MONEY, num(amount, 'Betrag')));
  const diff = Math.round((target - st().company.money) * 100) / 100;
  if (diff) st().addTransaction(diff, 'Entwicklerkonsole: Kapital gesetzt', diff > 0 ? 'income' : 'misc');
  return `Kapital: ${eur(st().company.money)}`;
}

/** Kapital erhöhen/verringern */
export function addMoney(amount: unknown): string {
  const diff = num(amount, 'Betrag');
  if (Math.abs(diff) > MAX_MONEY) throw new Error('Betrag zu groß');
  st().addTransaction(diff, 'Entwicklerkonsole: Buchung', diff >= 0 ? 'income' : 'misc');
  return `Kapital: ${eur(st().company.money)}`;
}

/** Unternehmensstufe setzen (Erfahrung der Stufe beginnt bei 0) */
export function setLevel(level: unknown): string {
  const lv = Math.round(num(level, 'Stufe'));
  if (lv < 1 || lv > MAX_LEVEL) throw new Error(`Stufe 1–${MAX_LEVEL}`);
  gameStore.setState((s) => ({ company: { ...s.company, level: lv, xp: 0 } }));
  return `Stufe ${lv}`;
}

/** Erfahrungspunkte hinzufügen (normale Stufenlogik, also ggf. Stufenaufstieg) */
export function addXp(amount: unknown): string {
  const xp = Math.round(num(amount, 'XP'));
  if (xp <= 0 || xp > 10_000_000) throw new Error('XP 1–10.000.000');
  st().addXp(xp);
  const c = st().company;
  return `Stufe ${c.level}, ${c.xp}/${xpForLevel(c.level)} XP`;
}

/** Reputation 0–100 setzen */
export function setReputation(value: unknown): string {
  const r = Math.max(0, Math.min(100, Math.round(num(value, 'Reputation'))));
  gameStore.setState((s) => ({ company: { ...s.company, reputation: r } }));
  return `Reputation ${r}`;
}

/** Alle Gegenstands-IDs, die sich spawnen lassen (Lager) */
export function itemIds(): string[] {
  return [...Object.keys(HARDWARE), ...TOOLS].sort();
}

/** Gegenstände ins Ersatzteillager legen (id oder „alle“) */
export function spawnItem(id: unknown, qty: unknown = 1): string {
  const n = Math.round(num(qty, 'Anzahl'));
  if (n < 1 || n > 999) throw new Error('Anzahl 1–999');
  const key = String(id ?? '').trim();
  const all = itemIds();
  const ids = key === 'alle' || key === 'all' ? Object.keys(HARDWARE).filter((h) => HARDWARE[h].shop) : [key];
  for (const i of ids) if (!all.includes(i)) throw new Error(`Unbekannter Gegenstand „${i}“ (Liste: items)`);
  for (const i of ids) st().addInventory(i, n);
  return ids.length === 1 ? `${n}× ${HARDWARE[ids[0]]?.name ?? ids[0]} im Lager (jetzt ${st().inventory[ids[0]]})` : `${n}× ${ids.length} Artikel ins Lager gelegt`;
}

/** Firmenfahrzeug kostenlos auf den Firmenparkplatz stellen (ohne Stufen- und Kapitalprüfung) */
export function spawnVehicle(type: unknown = 'transporter'): string {
  const t = String(type) as VehicleType;
  const def = VEHICLES[t];
  if (!def) throw new Error(`Unbekannter Fahrzeugtyp „${String(type)}“ (${Object.keys(VEHICLES).join(', ')})`);
  const s = st();
  const used = new Set(s.fleet.vehicles.filter((v) => v.at === 'office').map((v) => `${v.x}|${v.z}`));
  const spot = COMPANY_PARKING.find((p) => !used.has(`${p.x}|${p.z}`));
  if (!spot) throw new Error('Firmenparkplatz voll – erst ein Fahrzeug entfernen (fahrzeug-weg <id>)');
  const seq = s.fleet.seq + 1;
  const v: Vehicle = { id: `veh-${seq}`, type: t, plate: `K-DV ${100 + seq * 7}`, inventory: {}, at: 'office', x: spot.x, z: spot.z, heading: spot.heading, km: 0 };
  s.updateFleet((f) => {
    f.seq = seq;
    f.vehicles.push(v);
  });
  notify(`${def.name} (${v.plate}) steht auf dem Firmenparkplatz.`, 'success', 'Entwicklerkonsole');
  return `${def.name} ${v.plate} (${v.id}) gespawnt`;
}

/** Firmenfahrzeug entfernen (nur auf dem Firmengelände) */
export function removeVehicle(id: unknown): string {
  const v = st().fleet.vehicles.find((x) => x.id === String(id));
  if (!v) throw new Error(`Kein Fahrzeug „${String(id)}“ (${st().fleet.vehicles.map((x) => x.id).join(', ') || 'keine'})`);
  if (v.at !== 'office') throw new Error('Fahrzeug ist unterwegs – nur auf dem Firmengelände entfernbar');
  st().updateFleet((f) => {
    f.vehicles = f.vehicles.filter((x) => x.id !== v.id);
  });
  return `${v.id} entfernt`;
}

/** Spielzeit setzen: Minute des Tages (0–1439), optional Tag */
export function setTime(minute: unknown, day?: unknown): string {
  const m = Math.round(num(minute, 'Minute'));
  if (m < 0 || m > 1439) throw new Error('Minute 0–1439');
  const d = day === undefined || day === null ? st().time.day : Math.round(num(day, 'Tag'));
  if (d < st().time.day) throw new Error('Zurück in die Vergangenheit geht nicht (Termine/Abrechnungen)');
  gameStore.setState({ time: { day: d, minute: m } });
  return `Tag ${d}, ${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Godmode: Kapital und Reputation können nicht sinken (Wächter: src/systems/dev/godmode.ts) */
export function setGodmode(on: unknown): string {
  const want = on === true || on === 'an' || on === 'on' || on === 1 || on === '1';
  gameStore.setState((s) => ({
    progress: { ...s.progress, flags: want ? [...new Set([...s.progress.flags, GODMODE_FLAG])] : s.progress.flags.filter((f) => f !== GODMODE_FLAG) },
  }));
  return `Godmode ${want ? 'an' : 'aus'}`;
}

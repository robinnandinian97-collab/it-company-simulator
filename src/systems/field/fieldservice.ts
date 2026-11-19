import { gameStore, type GameState } from '@/state/gameStore';
import { notify, sound } from '@/core/events';
import { formatMoney } from '@/core/format';
import { HARDWARE } from '@/data/hardware';
import { CUSTOMERS } from '@/data/customers';
import { CITY_SPEED, COMPANY_PARKING, SITES, VEHICLES, type VehicleType } from '@/data/fleet';
import type { OnsiteJob, Ticket, Vehicle } from '@/types/domain';
import { FAULTS, TESTS } from '@/systems/repair/devices';
import type { DeviceType } from '@/types/domain';
import { absNow, closeTicket, markSolved } from '@/systems/tickets/tickets';
import { taskById } from '@/systems/network/exercises';
import { serverTaskById } from '@/systems/server/tasks';

/**
 * Außendienst: Fahrzeuge kaufen und beladen, zu Kunden fahren, vor Ort arbeiten und den Auftrag mit
 * Abschlussbericht und Kundenbestätigung abrechnen.
 *
 * - Fahrzeuge und Ladung stehen im Spielstand (`fleet`), der Aufenthaltsort des Spielers in `field`.
 * - Außendienstaufträge sind normale Tickets (Art „onsite“) mit `ticket.onsite`. Die eigentliche Arbeit läuft über
 *   die bestehenden Systeme: Netzwerk-Labor (lab.project), Server-Manager (srv.project) bzw. die Diagnose der
 *   Geräteannahme (TESTS/FAULTS). Gelöst wird über `markSolved`, abgerechnet über `closeTicket`.
 * - Werkzeuge und Ersatzteile sind Großhandelsartikel; sie werden aus dem Firmenlager ins Fahrzeug geladen.
 */

// ---------------------------------------------------------------- Fuhrpark
const st = () => gameStore.getState();
export const vehicleDef = (v: Pick<Vehicle, 'type'>) => VEHICLES[v.type];
export const vehicleById = (id: string | null | undefined, s: GameState = st()): Vehicle | undefined => s.fleet.vehicles.find((v) => v.id === id);
export const vehicleName = (v: Vehicle): string => `${vehicleDef(v).name} (${v.plate})`;

export function buyVehicleBlocked(s: GameState, type: VehicleType): string | null {
  const def = VEHICLES[type];
  if (s.company.level < def.level) return `Ab Unternehmensstufe ${def.level}.`;
  if (s.fleet.vehicles.length >= COMPANY_PARKING.length) return 'Der Firmenparkplatz ist voll (2 Stellplätze).';
  if (s.company.money < def.price) return 'Nicht genug Kapital.';
  return null;
}

export function buyVehicle(type: VehicleType): string | null {
  const s = st();
  const err = buyVehicleBlocked(s, type);
  if (err) return err;
  const def = VEHICLES[type];
  const seq = s.fleet.seq + 1;
  const used = new Set(s.fleet.vehicles.filter((v) => v.at === 'office').map((v) => `${v.x}|${v.z}`));
  const spot = COMPANY_PARKING.find((p) => !used.has(`${p.x}|${p.z}`)) ?? COMPANY_PARKING[0];
  const v: Vehicle = { id: `veh-${seq}`, type, plate: `K-NX ${100 + seq * 7}`, inventory: {}, at: 'office', x: spot.x, z: spot.z, heading: spot.heading, km: 0 };
  s.addTransaction(-def.price, `Firmenfahrzeug: ${def.name}`, 'misc');
  s.updateFleet((f) => {
    f.seq = seq;
    f.vehicles.push(v);
  });
  sound('cash');
  notify(`${def.name} (${v.plate}) steht auf dem Firmenparkplatz östlich des Eingangs.`, 'success', 'Fahrzeug gekauft');
  return null;
}

/** laufende Fahrzeugkosten (in die bestehenden Monatskosten eingespeist) */
export function fleetMonthly(s: GameState): { label: string; amount: number }[] {
  const sum = s.fleet.vehicles.reduce((a, v) => a + vehicleDef(v).monthly, 0);
  return sum ? [{ label: `Fahrzeuge (${s.fleet.vehicles.length}): Versicherung, Steuer, Wartung`, amount: sum }] : [];
}

// ---------------------------------------------------------------- Ladung
export const cargoUsed = (v: Vehicle): number => Object.values(v.inventory).reduce((a, n) => a + n, 0);
export const hasItem = (v: Vehicle, id: string): boolean => (v.inventory[id] ?? 0) > 0 || (vehicleDef(v).builtInTools ?? []).includes(id);

/** Aus dem Firmenlager ins Fahrzeug laden (nur am Firmenparkplatz) */
export function loadItem(vehicleId: string, componentId: string, qty = 1): string | null {
  const s = st();
  const v = vehicleById(vehicleId, s);
  if (!v) return 'Fahrzeug nicht gefunden.';
  if (v.at !== 'office') return 'Beladen geht nur auf dem Firmenparkplatz.';
  if (qty < 1) return 'Ungültige Menge.';
  if ((s.inventory[componentId] ?? 0) < qty) return `Im Lager sind nur ${s.inventory[componentId] ?? 0} Stück.`;
  if (cargoUsed(v) + qty > vehicleDef(v).capacity) return `Der Stauraum reicht nicht (${cargoUsed(v)}/${vehicleDef(v).capacity}).`;
  s.addInventory(componentId, -qty);
  s.updateFleet((f) => {
    const x = f.vehicles.find((y) => y.id === vehicleId)!;
    x.inventory[componentId] = (x.inventory[componentId] ?? 0) + qty;
  });
  return null;
}

/** Aus dem Fahrzeug zurück ins Firmenlager */
export function unloadItem(vehicleId: string, componentId: string, qty = 1): string | null {
  const s = st();
  const v = vehicleById(vehicleId, s);
  if (!v) return 'Fahrzeug nicht gefunden.';
  if (v.at !== 'office') return 'Entladen geht nur auf dem Firmenparkplatz.';
  if ((v.inventory[componentId] ?? 0) < qty) return 'So viel ist nicht geladen.';
  s.updateFleet((f) => {
    const x = f.vehicles.find((y) => y.id === vehicleId)!;
    x.inventory[componentId] -= qty;
    if (x.inventory[componentId] <= 0) delete x.inventory[componentId];
  });
  s.addInventory(componentId, qty);
  return null;
}

/** Was fehlt im Fahrzeug für diesen Auftrag? */
export function missingFor(v: Vehicle | undefined, job: OnsiteJob): { tools: string[]; parts: string[] } {
  if (!v) return { tools: [...job.tools], parts: [...job.parts] };
  const need: Record<string, number> = {};
  for (const p of job.parts.filter((p) => !job.partsUsed.includes(p))) need[p] = (need[p] ?? 0) + 1;
  return {
    tools: job.tools.filter((t) => !hasItem(v, t)),
    parts: Object.entries(need).filter(([id, n]) => (v.inventory[id] ?? 0) < n).map(([id]) => id),
  };
}

// ---------------------------------------------------------------- Fahrten
export const siteOf = (customerId: string) => SITES[customerId];
export const placeName = (at: string): string => (at === 'office' ? 'Firmensitz Nexus IT' : (CUSTOMERS.find((c) => c.id === at)?.name ?? at));

/** Entfernung zwischen zwei Orten (km) */
export function distanceKm(from: string, to: string): number {
  if (from === to) return 0;
  const a = from === 'office' ? 0 : (SITES[from]?.km ?? 5);
  const b = to === 'office' ? 0 : (SITES[to]?.km ?? 5);
  return from === 'office' || to === 'office' ? Math.max(a, b) : Math.abs(a - b) + 4;
}

export function tripInfo(v: Vehicle, to: string): { km: number; minutes: number; cost: number } {
  const km = distanceKm(v.at, to);
  const minutes = Math.round((km / (CITY_SPEED * vehicleDef(v).speed)) * 60) + 4;
  return { km, minutes, cost: Math.round(km * vehicleDef(v).perKm * 100) / 100 };
}

/** Ziele: Firma und Kunden mit angenommenem Außendienstauftrag */
export function destinations(s: GameState = st()): string[] {
  const out = new Set<string>(['office']);
  for (const t of s.tickets) if (t.kind === 'onsite' && t.status === 'in_bearbeitung') out.add(t.customerId);
  return [...out];
}

/**
 * Fahrzeug an einer Stelle abstellen (Godot-Welt: Position nach dem Aussteigen). Ändert nur Position und
 * Ausrichtung, nicht den Standort (`at`) – Ankunft beim Kunden regelt die Fahrt. Rückgabe: Fehlermeldung oder null.
 */
export function parkVehicle(vehicleId: string, x: number, z: number, heading: number): string | null {
  if (![x, z, heading].every((n) => typeof n === 'number' && Number.isFinite(n))) return 'Ungültige Position.';
  if (Math.abs(x) > 5000 || Math.abs(z) > 5000) return 'Position außerhalb der Welt.';
  if (!st().fleet.vehicles.some((v) => v.id === vehicleId)) return 'Fahrzeug nicht gefunden.';
  const h = Math.atan2(Math.sin(heading), Math.cos(heading));
  st().updateFleet((f) => {
    const v = f.vehicles.find((y) => y.id === vehicleId);
    if (v) Object.assign(v, { x: Math.round(x * 100) / 100, z: Math.round(z * 100) / 100, heading: Math.round(h * 1000) / 1000 });
  });
  return null;
}

/**
 * Fahrt mit dem Fahrzeug (Spieler sitzt darin). Spielzeit läuft um die Fahrzeit weiter, Kosten werden gebucht.
 * Ankunftsposition setzt die Welt (Parkplatz des Standorts). Rückgabe: Fehlermeldung oder null.
 */
export function travel(vehicleId: string, to: string, pose: { x: number; z: number; heading: number }): string | null {
  const s = st();
  const v = vehicleById(vehicleId, s);
  if (!v) return 'Fahrzeug nicht gefunden.';
  if (v.at === to) return 'Du bist bereits dort.';
  if (to !== 'office' && !SITES[to]) return 'Unbekannter Standort.';
  const trip = tripInfo(v, to);
  s.advanceMinutes(trip.minutes);
  gameStore.getState().addTransaction(-trip.cost, `Fahrt ${placeName(v.at)} → ${placeName(to)} (${trip.km} km, ${vehicleDef(v).name})`, 'misc');
  gameStore.getState().updateFleet((f) => {
    const x = f.vehicles.find((y) => y.id === vehicleId)!;
    Object.assign(x, { at: to, km: x.km + trip.km, ...pose });
  });
  gameStore.getState().setField({ at: to, vehicleId });
  // Ankunft beim Kunden: Beginn der Arbeitszeit für seine Außendienstaufträge
  const now = absNow();
  for (const t of gameStore.getState().tickets) {
    if (t.kind !== 'onsite' || t.status !== 'in_bearbeitung' || t.customerId !== to || t.onsite?.arrivedAt !== undefined) continue;
    gameStore.getState().updateTicket(t.id, (x) => {
      x.onsite!.arrivedAt = now;
      x.onsite!.log.push(`Ankunft vor Ort (Anfahrt ${trip.km} km, ${trip.minutes} Min.)`);
    });
  }
  notify(`Angekommen: ${placeName(to)} · ${trip.km} km, ${trip.minutes} Min., ${formatMoney(trip.cost)}`, 'info', 'Fahrt beendet');
  return null;
}

// ---------------------------------------------------------------- Arbeit vor Ort
export const onsiteTickets = (s: GameState, customerId: string): Ticket[] =>
  s.tickets.filter((t) => t.kind === 'onsite' && t.status === 'in_bearbeitung' && t.customerId === customerId);

/** Fahrzeug, mit dem der Spieler beim Kunden ist */
export const vehicleHere = (s: GameState = st()): Vehicle | undefined => {
  const v = vehicleById(s.field.vehicleId, s);
  return v && v.at === s.field.at ? v : undefined;
};

const update = (id: string, fn: (job: OnsiteJob, t: Ticket) => void) => gameStore.getState().updateTicket(id, (t) => t.onsite && fn(t.onsite, t));

/**
 * Arbeit an einer Station beginnen. Netzwerk/Server: Kundensystem wird als Projekt im Netzwerk-Labor bzw.
 * Server-Manager geladen. Rückgabe: welches Werkzeug geöffnet werden soll – oder eine Fehlermeldung.
 */
export function startWork(ticketId: string): { open: 'netlab' | 'server' | 'device' } | { error: string } {
  const s = st();
  const t = s.tickets.find((x) => x.id === ticketId);
  const job = t?.onsite;
  if (!t || !job || t.status !== 'in_bearbeitung') return { error: 'Kein offener Außendienstauftrag.' };
  if (s.field.at !== t.customerId) return { error: 'Dieser Auftrag wird beim Kunden vor Ort erledigt.' };
  const v = vehicleHere(s);
  const miss = missingFor(v, job);
  if (miss.tools.length) return { error: `Im Fahrzeug fehlt Werkzeug: ${miss.tools.map((id) => HARDWARE[id]?.name ?? id).join(', ')}.` };
  if (job.work === 'device') return { open: 'device' };
  if (job.work === 'lab') {
    if (s.lab.project && s.lab.project.ticketId !== t.id) return { error: 'Im Netzwerk-Labor ist noch ein anderes Kundenprojekt geöffnet. Schließe es zuerst ab.' };
    if (!s.lab.project) {
      const task = taskById(job.labTask ?? '');
      if (!task) return { error: 'Aufgabe fehlt.' };
      s.updateLab((lab) => void (lab.project = { ticketId: t.id, taskId: task.id, topology: task.build() }));
      update(t.id, (j) => void j.log.push('Netzwerkschrank geöffnet, Konfiguration geprüft (Konsole/Service-Notebook)'));
    }
    return { open: 'netlab' };
  }
  if (s.srv.project && s.srv.project.ticketId !== t.id) return { error: 'Im Server-Manager ist noch ein anderer Kundenauftrag geöffnet. Schließe ihn zuerst ab.' };
  if (!s.srv.project) {
    const task = serverTaskById(job.srvTask ?? '');
    if (!task) return { error: 'Aufgabe fehlt.' };
    const env = task.build(CUSTOMERS.find((c) => c.id === t.customerId)?.name ?? 'Kunde');
    s.updateSrv((srv) => void (srv.project = { ticketId: t.id, taskId: task.id, env }));
    update(t.id, (j) => void j.log.push('Am Server angemeldet, Dienste und Konfiguration geprüft'));
  }
  return { open: 'server' };
}

/** Diagnose an einem Gerät beim Kunden (Prüfschritte wie in der Geräteannahme) */
export const onsiteTests = (job: OnsiteJob) => (job.deviceType ? TESTS[job.deviceType as DeviceType] : {});

export function runOnsiteTest(ticketId: string, testId: string): { error: string } | { result: string } {
  const t = st().tickets.find((x) => x.id === ticketId);
  const job = t?.onsite;
  if (!t || !job?.deviceType || !job.fault) return { error: 'Kein Gerät zu prüfen.' };
  const test = onsiteTests(job)[testId];
  if (!test) return { error: 'Unbekannter Prüfschritt.' };
  if (t.solved) return { error: 'Das Problem ist bereits behoben.' };
  st().advanceMinutes(test.minutes);
  const result = test.result[job.fault] ?? test.result.default;
  update(ticketId, (j) => {
    if (!j.tests.includes(testId)) {
      j.tests.push(testId);
      j.log.push(`Prüfung: ${test.label}`);
    }
  });
  sound('typing', 0.5);
  return { result };
}

export function setOnsiteDiagnosis(ticketId: string, fault: NonNullable<OnsiteJob['fault']>): string | null {
  const t = st().tickets.find((x) => x.id === ticketId);
  const job = t?.onsite;
  if (!job?.deviceType) return 'Kein Gerät.';
  if (!job.tests.length) return 'Führe zuerst mindestens einen Prüfschritt durch.';
  if (!FAULTS[fault].types.includes(job.deviceType)) return 'Diese Ursache passt nicht zu diesem Gerät.';
  update(ticketId, (j) => void (j.diagnosis = fault));
  return null;
}

/** Reparatur vor Ort; Ersatzteil kommt aus dem Fahrzeug */
export function performOnsiteRepair(ticketId: string): { error: string } | { ok: boolean; text: string } {
  const s = st();
  const t = s.tickets.find((x) => x.id === ticketId);
  const job = t?.onsite;
  if (!t || !job?.deviceType || !job.fault) return { error: 'Kein Gerät.' };
  if (!job.diagnosis) return { error: 'Lege zuerst eine Diagnose fest.' };
  if (s.field.at !== t.customerId) return { error: 'Nur vor Ort möglich.' };
  const v = vehicleHere(s);
  const part = FAULTS[job.diagnosis].part?.[job.deviceType];
  if (part && !(v && (v.inventory[part] ?? 0) > 0)) return { error: `${HARDWARE[part]?.name ?? part} ist nicht im Fahrzeug. Ohne Ersatzteil geht es nicht – ggf. zurückfahren und laden.` };
  if (part)
    gameStore.getState().updateFleet((f) => {
      const x = f.vehicles.find((y) => y.id === v!.id)!;
      x.inventory[part] -= 1;
      if (x.inventory[part] <= 0) delete x.inventory[part];
    });
  gameStore.getState().advanceMinutes(FAULTS[job.diagnosis].minutes);
  if (job.diagnosis !== job.fault) {
    update(ticketId, (j) => {
      j.failedAttempts += 1;
      j.log.push(`Maßnahme „${FAULTS[job.diagnosis!].label}“ ohne Erfolg${part ? ` (${HARDWARE[part]?.name} verbaut, nicht berechnet)` : ''}`);
      delete j.diagnosis;
    });
    sound('error');
    return { ok: false, text: `Nach der Maßnahme „${FAULTS[job.diagnosis].label}“ besteht der Fehler weiter. Prüfe weiter.` };
  }
  update(ticketId, (j) => {
    if (part) j.partsUsed.push(part);
    j.log.push(`Behoben: ${FAULTS[job.fault!].label}${part ? ` – ${HARDWARE[part]?.name} eingebaut` : ''}`);
    j.solvedAt = absNow();
  });
  markSolved(ticketId);
  return { ok: true, text: 'Funktionstest bestanden. Lass dir den Abschlussbericht vom Ansprechpartner bestätigen.' };
}

/** Abschluss beim Kunden: Bericht, Teile (aus dem Fahrzeug), Arbeitszeit, Bestätigung → Rechnung */
export function submitReport(ticketId: string, causeId: string | null, notes: string): { error: string } | { paid: number } {
  const s = st();
  const t = s.tickets.find((x) => x.id === ticketId);
  const job = t?.onsite;
  if (!t || !job || t.status !== 'in_bearbeitung') return { error: 'Kein offener Auftrag.' };
  if (s.field.at !== t.customerId) return { error: 'Die Bestätigung gibt der Kunde vor Ort.' };
  if (!t.solved) return { error: 'Das Problem ist noch nicht behoben.' };
  if (!causeId) return { error: 'Bitte die Diagnose (Ursache) dokumentieren.' };
  // Material für Netzwerk-/Serverarbeiten (z. B. Switch, Patchkabel) jetzt aus dem Fahrzeug verbrauchen
  const v = vehicleHere(s);
  const miss = missingFor(v, job);
  if (miss.parts.length && job.work !== 'device') return { error: `Im Fahrzeug fehlt Material: ${miss.parts.map((id) => HARDWARE[id]?.name ?? id).join(', ')}.` };
  const consume = job.work === 'device' ? [] : job.parts.filter((p) => !job.partsUsed.includes(p));
  if (consume.length && v)
    gameStore.getState().updateFleet((f) => {
      const x = f.vehicles.find((y) => y.id === v.id)!;
      for (const p of consume) {
        x.inventory[p] -= 1;
        if (x.inventory[p] <= 0) delete x.inventory[p];
      }
    });
  const now = absNow();
  const contact = CUSTOMERS.find((c) => c.id === t.customerId)?.contact.split(' (')[0] ?? 'Kunde';
  gameStore.getState().updateTicket(ticketId, (x) => {
    const j = x.onsite!;
    j.partsUsed.push(...consume);
    if (consume.length) j.log.push(`Material verbaut: ${consume.map((id) => HARDWARE[id]?.name ?? id).join(', ')}`);
    j.report = { causeId, confirmedBy: contact, minutes: Math.max(0, now - (j.arrivedAt ?? now)), at: now, notes: notes.trim() };
    x.partsUsed = [...j.partsUsed];
  });
  const res = closeTicket(ticketId, causeId);
  if (!res) return { error: 'Das Ticket konnte nicht abgeschlossen werden.' };
  return { paid: res.paid };
}

/** Darf das Kundenprojekt (Netzwerk-Labor/Server-Manager) hier bearbeitet werden? Außendienst nur beim Kunden. */
export function projectHere(ticketId: string, s: GameState = st()): boolean {
  const t = s.tickets.find((x) => x.id === ticketId);
  return !t || t.kind !== 'onsite' || s.field.at === t.customerId;
}

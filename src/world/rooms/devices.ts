import { Group, type Scene } from 'three';
import type { Materials } from '../materials';
import type { ItemSystem } from '@/systems/items/ItemSystem';
import { box, group } from '../helpers';
import { pcTower } from '../props/computers';
import { gameStore } from '@/state/gameStore';
import { bus, notify } from '@/core/events';
import { formatMoney } from '@/core/format';
import { HARDWARE } from '@/data/hardware';
import { CUSTOMERS } from '@/data/customers';
import type { CustomerDevice, DeviceFault, DeviceType } from '@/types/domain';
import type { InfoAction, InfoRow, InfoSection } from '@/types/ui';
import {
  ACCESSORIES,
  COUNTER_SPOTS,
  DAMAGES,
  FAULTS,
  STAGE_LABEL,
  TESTS,
  TYPE_LABEL,
  deviceById,
  deviceTitle,
  deviceWhere,
  faultsFor,
  partFor,
  performRepair,
  runDeviceTest,
  setDiagnosis,
  startDesktopRepair,
  testResult,
} from '@/systems/repair/devices';
import { absToText } from '@/systems/tickets/tickets';
import { openInfo } from './interact';

/**
 * Kundengeräte als Gegenstände in der Welt (Item-System) und ihre Bedienung:
 * Untersuchen (F) zeigt Annahmeprotokoll, Status und – auf dem Montageplatz – die Reparaturschritte.
 */

/** Einfache Modelle; Ursprung = Unterseite Mitte, Vorderseite = lokal +Z */
export function deviceModel(m: Materials, type: DeviceType): Group {
  if (type === 'desktop') return pcTower(m, { glass: false, h: 0.42 });
  if (type === 'laptop') {
    const g = group('laptop-closed');
    box(0.34, 0.018, 0.24, m.plasticBlack, 0, 0.009, 0, g);
    box(0.34, 0.008, 0.24, m.metalDark, 0, 0.022, 0, g);
    box(0.06, 0.004, 0.012, m.aluminum, 0, 0.028, 0.06, g, { cast: false });
    return g;
  }
  const g = group('printer-small');
  box(0.42, 0.22, 0.36, m.plasticWhite, 0, 0.11, 0, g);
  box(0.4, 0.05, 0.3, m.plasticGrey, 0, 0.245, -0.02, g);
  box(0.3, 0.012, 0.12, m.plasticBlack, 0, 0.16, 0.185, g);
  box(0.36, 0.06, 0.02, m.plasticGrey, 0, 0.05, 0.185, g);
  box(0.06, 0.03, 0.012, m.screenOff, 0.14, 0.24, 0.13, g, { cast: false });
  return g;
}

/** Darstellung in der Hand je Gerätetyp (auch für Kundengeräte im Außendienst) */
export const DEVICE_HOLD: Record<DeviceType, { offset: [number, number, number]; rotation: [number, number, number]; size: number }> = {
  desktop: { offset: [0, -0.42, -0.62], rotation: [0.1, Math.PI / 2, 0], size: 0.42 },
  laptop: { offset: [0.05, -0.3, -0.5], rotation: [0.5, 0, 0], size: 0.34 },
  printer: { offset: [0, -0.4, -0.62], rotation: [0.15, 0, 0], size: 0.42 },
};

/** Gegenstände der Kundengeräte mit dem Spielstand abgleichen (Annahme, Abschluss, Laden) */
export function createDeviceItems(scene: Scene, items: ItemSystem, mats: Materials): (list: CustomerDevice[]) => void {
  const registered = new Set<string>();
  return (list) => {
    const wanted = new Map(list.filter((d) => d.stage !== 'abgeschlossen').map((d) => [d.id, d]));
    for (const id of [...registered]) {
      if (!wanted.has(id)) {
        items.unregister(id);
        registered.delete(id);
      }
    }
    for (const d of wanted.values()) {
      if (registered.has(d.id) || items.has(d.id)) continue;
      const obj = deviceModel(mats, d.type);
      const loc = gameStore.getState().items[d.id];
      if (loc?.loc === 'world') {
        obj.position.set(loc.x, loc.y, loc.z);
        obj.rotation.y = loc.ry;
      } else {
        const [x, y, z] = COUNTER_SPOTS[0];
        obj.position.set(x, y, z);
        obj.rotation.y = Math.PI / 2;
      }
      scene.add(obj);
      const customer = CUSTOMERS.find((c) => c.id === d.customerId)?.name ?? '';
      const ticketId = d.ticketId;
      items.register({
        id: d.id,
        name: `${deviceTitle(d)} · ${customer}`,
        object: obj,
        hold: DEVICE_HOLD[d.type],
        // während der PC geöffnet in der PC-Montage liegt, zeigt der Montageplatz das Gerät
        available: () => {
          const s = gameStore.getState();
          return s.pcBuild?.ticketId !== ticketId && s.expansion.parked?.ticketId !== ticketId;
        },
        inspect: () => openDeviceCard(d.id),
      });
      registered.add(d.id);
    }
  };
}

/** Karte zum Kundengerät: Protokoll, Status, Reparatur am Montageplatz */
export function openDeviceCard(id: string, last?: string): void {
  const s = gameStore.getState();
  const d = deviceById(id, s);
  if (!d) return;
  const t = s.tickets.find((x) => x.id === d.ticketId);
  const c = CUSTOMERS.find((x) => x.id === d.customerId);
  const where = deviceWhere(s, id);
  const label = (list: { id: string; label: string }[], ids: string[]) => (ids.length ? ids.map((x) => list.find((o) => o.id === x)?.label ?? x).join(', ') : '–');
  const sections: InfoSection[] = [
    {
      heading: 'Auftrag',
      rows: [
        { label: 'Ticket', value: t ? `${t.number} · ${t.priority}` : '–' },
        { label: 'Kunde', value: `${c?.name ?? ''} (${d.intake.contact})` },
        { label: 'Status', value: STAGE_LABEL[d.stage], status: d.stage === 'ersatzteile' ? 'warn' : d.stage === 'repariert' || d.stage === 'abholbereit' ? 'ok' : undefined },
        { label: 'Fertig bis', value: t ? absToText(t.deadline) : '–' },
        { label: 'Seriennummer', value: d.serial },
      ],
    },
    {
      heading: 'Annahmeprotokoll',
      rows: [
        { label: 'Fehlerbeschreibung', value: d.intake.description },
        { label: 'Sichtbare Schäden', value: label(DAMAGES[d.type], d.intake.damages) },
        { label: 'Zubehör', value: label(ACCESSORIES[d.type], d.intake.accessories) },
      ],
    },
  ];
  const actions: InfoAction[] = [];
  const done = d.stage === 'repariert' || d.stage === 'abholbereit';
  if (done) {
    sections.push({ heading: 'Nächster Schritt', text: d.stage === 'repariert' ? 'Bring das Gerät zum Empfang (Theke). Dann wird der Kunde zur Abholung benachrichtigt.' : 'Das Gerät liegt zur Abholung bereit. Der Kunde kommt zum vereinbarten Termin.' });
  } else if (where !== 'bench') {
    sections.push({ heading: 'Nächster Schritt', text: 'Stelle das Gerät in der PC-Werkstatt auf den Montageplatz der Reparatur-Werkbank (Ostwand) und untersuche es dort erneut.' });
  } else if (d.type === 'desktop') {
    sections.push({ heading: 'Reparatur', text: 'Desktop-PCs reparierst du in der PC-Montage: einschalten (POST), Fehler eingrenzen, Teile tauschen, Betriebssystem/Treiber prüfen und den Belastungstest bestehen.' });
    actions.push({
      label: 'In der PC-Montage öffnen',
      primary: true,
      onClick: () => {
        const err = startDesktopRepair(id);
        if (err) {
          notify(err, 'warning', 'Nicht möglich');
          return false;
        }
        window.setTimeout(() => bus.emit('ui:open-pcbuild', {}), 0);
        return true;
      },
    });
  } else {
    const tests = TESTS[d.type];
    const rows: InfoRow[] = d.tests.map((tid) => ({ label: tests[tid].label, value: testResult(d, tid) }));
    sections.push({ heading: 'Prüfschritte', rows: rows.length ? rows : [{ label: '–', value: 'Noch nichts geprüft.', status: 'muted' }] });
    if (last) sections.push({ heading: 'Ergebnis', text: last });
    if (d.diagnosis) {
      const part = partFor(d, d.diagnosis);
      sections.push({
        heading: 'Diagnose',
        rows: [
          { label: 'Festgelegte Ursache', value: FAULTS[d.diagnosis].label },
          { label: 'Ersatzteil', value: part ? `${HARDWARE[part].name} (${s.inventory[part] ?? 0} auf Lager, ${formatMoney(HARDWARE[part].price)})` : 'keins nötig', status: part && !(s.inventory[part] ?? 0) ? 'warn' : undefined },
        ],
      });
    }
    if (d.failedAttempts) sections.push({ heading: 'Hinweis', text: `Bisher ${d.failedAttempts} erfolglose Reparaturversuche – überprüfe die Diagnose.` });
    for (const [tid, test] of Object.entries(tests)) {
      if (d.tests.includes(tid)) continue;
      actions.push({
        label: `${test.label} (${test.minutes} Min.)`,
        onClick: () => {
          const r = runDeviceTest(id, tid);
          if ('error' in r) notify(r.error, 'warning', 'Nicht möglich');
          openDeviceCard(id);
          return false;
        },
      });
    }
    if (d.tests.length) actions.push({ label: d.diagnosis ? 'Diagnose ändern' : 'Diagnose festlegen', onClick: () => (openDiagnosis(id), false) });
    if (d.diagnosis) {
      actions.push({
        label: `Reparatur durchführen (${FAULTS[d.diagnosis].minutes} Min.)`,
        primary: true,
        onClick: () => {
          const r = performRepair(id);
          if ('error' in r) {
            notify(r.error, 'warning', 'Nicht möglich');
            return false;
          }
          notify(r.text, r.ok ? 'success' : 'warning', r.ok ? 'Reparatur abgeschlossen' : 'Fehler besteht weiter');
          openDeviceCard(id, r.text);
          return false;
        },
      });
    }
  }
  openInfo({
    title: deviceTitle(d),
    subtitle: `${TYPE_LABEL[d.type]} · angenommen ${absToText(d.createdAt)}`,
    tag: 'Kundengerät',
    sections,
    learn: {
      topic: 'Fehlersuche',
      text: 'Systematisch vorgehen: Symptom genau beschreiben, mögliche Ursachen sammeln, mit gezielten Tests eine nach der anderen ausschließen – erst dann Teile tauschen. Gleiche Symptome (z. B. „Windows startet nicht“) können Software- oder Hardwareursachen haben.',
    },
    actions,
  });
}

/** Diagnose auswählen (alle Ursachen, die für diesen Gerätetyp in Frage kommen) */
function openDiagnosis(id: string): void {
  const d = deviceById(id);
  if (!d) return;
  openInfo({
    title: `Diagnose: ${deviceTitle(d)}`,
    subtitle: 'Welche Ursache erklärt alle Beobachtungen?',
    tag: 'Kundengerät',
    sections: [
      { heading: 'Beobachtungen', list: d.tests.map((tid) => `${TESTS[d.type as 'laptop' | 'printer'][tid].label}: ${testResult(d, tid)}`) },
      {
        heading: 'Ursache',
        fields: [
          {
            id: 'fault',
            label: 'Diagnose',
            type: 'select',
            options: faultsFor(d.type).map((f) => ({ value: f, label: FAULTS[f].label + (FAULTS[f].part?.[d.type] ? ` – Teil: ${HARDWARE[FAULTS[f].part![d.type]!].name}` : '') })),
            value: d.diagnosis,
          },
        ],
      },
    ],
    actions: [
      {
        label: 'Diagnose übernehmen',
        primary: true,
        onClick: (v) => {
          const err = setDiagnosis(id, v.fault as DeviceFault);
          if (err) notify(err, 'warning', 'Nicht möglich');
          openDeviceCard(id);
          return false;
        },
      },
      { label: 'Zurück', onClick: () => (openDeviceCard(id), false) },
    ],
  });
}

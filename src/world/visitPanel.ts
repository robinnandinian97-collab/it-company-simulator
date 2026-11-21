import type { InfoAction, InfoPanelData, InfoRow, InfoSection } from '@/types/ui';
import type { BenchInfo, VisitInfo } from '@/systems/field/fieldservice';

/**
 * KUNDENDIALOG an der Haustür (Außenwelt A4, nach `godot/scripts/world/visit_dialog.gd`) – rein, ohne Three.js.
 * Baut aus den Kerndaten (`doorbell()`) das Info-Fenster: Ansprechpartner, Begrüßung, je Auftrag das Anliegen in
 * Kundenworten, Station, Zeit vor Ort, Fehlendes im Fahrzeug, Gerät, Abschlussbericht – und die passenden Knöpfe.
 * Die Aktionen selbst führt der Aufrufer aus (Kernfunktionen), danach wird der Dialog neu aufgebaut.
 */
export interface VisitHandlers {
  start(ticketId: string): void;
  enter(): void;
  takeDevice(ticketId: string): void;
  returnDevice(ticketId: string): void;
  report(ticketId: string, causeId: string): void;
  /** Firmenwagen mit Arbeitsbank beim Kunden (Geräte werden im Transporter repariert) */
  workshop: boolean;
  /** Hände frei (Gerät kann übergeben werden) */
  handsFree: boolean;
}

const WHERE: Record<string, string> = { kunde: 'beim Kunden', spieler: 'in deinen Händen', fahrzeug: 'auf der Arbeitsbank im Transporter', zurueck: 'zurückgegeben' };

export function visitPanel(v: VisitInfo, h: VisitHandlers): InfoPanelData {
  const sections: InfoSection[] = [{ heading: `${v.contact} · ${v.role}`, text: `„${v.greeting}“` }];
  const actions: InfoAction[] = [];
  const reopen = (fn: () => void) => () => {
    fn();
    return false;
  };
  for (const j of v.jobs) {
    const rows: InfoRow[] = [
      { label: 'Anliegen', value: j.problem },
      { label: 'Wo', value: j.station },
      { label: 'Zeit vor Ort', value: `ca. ${j.minutes} Min.` },
      { label: 'Status', value: j.solved ? 'behoben' : j.started ? 'in Arbeit' : 'noch nicht besprochen', status: j.solved ? ('ok' as const) : j.started ? ('warn' as const) : ('muted' as const) },
    ];
    if (j.device) rows.push({ label: 'Gerät', value: `${j.device.label} – ${WHERE[j.device.at] ?? j.device.at}`, status: 'muted' as const });
    if (j.missingTools.length) rows.push({ label: 'Fehlt im Fahrzeug (Werkzeug)', value: j.missingTools.join(', '), status: 'error' as const });
    if (j.missingParts.length) rows.push({ label: 'Fehlt im Fahrzeug (Material)', value: j.missingParts.join(', '), status: 'error' as const });
    const section: InfoSection = { heading: `${j.number} · ${j.title}`, rows };
    const deviceFlow = !!j.device && h.workshop;
    const deviceBack = !j.device || j.device.at === 'zurueck' || (!deviceFlow && j.device.at === 'kunde');
    if (j.solved && deviceBack && j.causes.length) {
      section.fields = [{ id: `cause:${j.ticketId}`, label: 'Ursache für den Abschlussbericht', type: 'select', options: [{ value: '', label: '– bitte wählen –' }, ...j.causes.map((c) => ({ value: c.id, label: c.label }))] }];
    }
    sections.push(section);

    if (!j.started) actions.push({ label: `Auftrag ${j.number} besprechen und starten`, primary: actions.length === 0, onClick: reopen(() => h.start(j.ticketId)) });
    else if (deviceFlow && !j.solved && (j.device!.at === 'kunde')) actions.push({ label: h.handsFree ? `${j.device!.label} entgegennehmen` : `${j.device!.label} entgegennehmen (erst Hände frei machen)`, primary: true, onClick: reopen(() => h.takeDevice(j.ticketId)) });
    else if (deviceFlow && j.solved && j.device!.at === 'spieler') actions.push({ label: `Repariertes Gerät zurückgeben (${j.number})`, primary: true, onClick: reopen(() => h.returnDevice(j.ticketId)) });
    if (j.solved && deviceBack) actions.push({ label: `Bericht ${j.number} bestätigen lassen und abrechnen`, primary: true, onClick: (vals) => (h.report(j.ticketId, String(vals[`cause:${j.ticketId}`] ?? '')), false) });
  }
  if (!v.jobs.length) sections.push({ heading: 'Aufträge', text: 'Für diesen Kunden liegt kein angenommener Außendienstauftrag vor.' });
  if (v.jobs.length && !v.arrived) sections.push({ heading: 'Hinweis', text: 'Fahr mit einem Firmenfahrzeug vor und halte auf dem Grundstück an – erst dann hast du Werkzeug und Material dabei.' });
  if (v.jobs.some((j) => j.started && (!j.device || !h.workshop)) && v.arrived) actions.push({ label: 'Hereinkommen (Arbeitsplätze und Technik vor Ort)', onClick: () => (h.enter(), true) });
  actions.push({ label: 'Verabschieden', onClick: () => true });
  return { title: v.company, subtitle: v.vehicle ? `Mit ${v.vehicle} vor Ort` : 'Ohne Firmenwagen vor Ort', tag: 'Kundenbesuch', sections, actions };
}

// ------------------------------------------------------------------ Arbeitsbank im Transporter (nach workbench_panel.gd)

export interface BenchHandlers {
  test(testId: string): void;
  diagnose(faultId: string): void;
  repair(): void;
  takeOff(): void;
}

/**
 * Reparaturfenster an der Arbeitsbank: Fehlerbild, Prüfschritte (Dauer, Ergebnis), mögliche Ursachen mit benötigtem
 * Ersatzteil und Bestand im Fahrzeug, Diagnose, Reparatur, Gerät von der Bank nehmen.
 */
export function benchPanel(b: BenchInfo, h: BenchHandlers): InfoPanelData {
  const reopen = (fn: () => void) => () => {
    fn();
    return false;
  };
  const sections: InfoSection[] = [
    {
      heading: `${b.device} · ${b.number}`,
      rows: [
        { label: 'Fehlerbild', value: b.problem },
        { label: 'Status', value: b.solved ? 'repariert – zurück zum Kunden bringen' : b.diagnosis ? 'Diagnose gestellt' : 'in Prüfung', status: b.solved ? 'ok' : 'warn' },
        ...(b.failedAttempts ? [{ label: 'Fehlversuche', value: String(b.failedAttempts), status: 'error' as const }] : []),
      ],
    },
    { heading: 'Prüfschritte', rows: b.tests.map((t) => ({ label: `${t.label} (${t.minutes} Min.)`, value: t.done ? (t.result ?? '') : 'noch nicht geprüft', status: t.done ? ('ok' as const) : ('muted' as const) })) },
  ];
  const actions: InfoAction[] = [];
  if (!b.solved) {
    sections.push({
      heading: 'Mögliche Ursachen',
      rows: b.faults.map((f) => ({
        label: f.label,
        value: f.part ? `${f.part} · im Fahrzeug: ${f.inVehicle}${f.inVehicle ? '' : ' (fehlt im Fahrzeug)'}` : 'ohne Ersatzteil',
        status: f.id === b.diagnosis ? ('ok' as const) : f.part && !f.inVehicle ? ('error' as const) : undefined,
      })),
      fields: [{ id: 'fault', label: 'Diagnose', type: 'select', value: b.diagnosis ?? '', options: [{ value: '', label: '– Ursache wählen –' }, ...b.faults.map((f) => ({ value: f.id, label: f.label }))] }],
    });
    for (const t of b.tests.filter((x) => !x.done)) actions.push({ label: `Prüfen: ${t.label}`, onClick: reopen(() => h.test(t.id)) });
    actions.push({ label: 'Diagnose festlegen', onClick: (vals) => (h.diagnose(String(vals.fault ?? '')), false) });
    if (b.diagnosis) actions.push({ label: 'Reparatur durchführen', primary: true, onClick: reopen(() => h.repair()) });
  }
  // „Schließen“ bringt das Info-Fenster selbst mit
  actions.push({ label: 'Gerät von der Bank nehmen', primary: b.solved, onClick: () => (h.takeOff(), true) });
  if (b.log.length) sections.push({ heading: 'Arbeitsprotokoll', list: b.log });
  return { title: 'Mobile Werkstatt · Arbeitsbank', subtitle: b.vehicle ?? undefined, tag: 'Reparatur', sections, actions };
}

import { HARDWARE } from '@/data/hardware';
import type { HardwareComponent } from '@/types/domain';

/**
 * PC-Building: Datenmodell und Regeln.
 * Alles hier ist reine Logik ohne Darstellung – die Montage-Oberfläche und das 3D-Modell
 * lesen nur den Zustand und rufen diese Funktionen auf.
 */

export type SlotId =
  | 'case'
  | 'mainboard'
  | 'cpu'
  | 'paste'
  | 'cooler'
  | `ram${0 | 1 | 2 | 3}`
  | `m2${0 | 1}`
  | `sata${0 | 1}`
  | 'gpu'
  | 'psu'
  | `fan${0 | 1 | 2}`;

export interface BiosSettings {
  bootMode: 'uefi' | 'legacy';
  secureBoot: boolean;
  tpm: boolean;
  xmp: boolean;
  bootFirst: 'usb' | 'm2-0' | 'm2-1' | 'sata-0' | 'sata-1' | 'net';
}

export interface TestReport {
  passed: boolean;
  grade: string;
  lines: { status: 'ok' | 'warn' | 'fail'; label: string; text: string }[];
}

export interface PcBuild {
  id: string;
  name: string;
  /** Slot → Komponenten-ID (Wärmeleitpaste: 'paste-std') */
  parts: Partial<Record<SlotId, string>>;
  posted: boolean;
  bios: BiosSettings;
  biosConfirmed: boolean;
  /** Ziel-Laufwerk der Installation (Slot) */
  osOn: SlotId | null;
  drivers: string[];
  updated: boolean;
  test: TestReport | null;
  /** höchste genutzte Hilfestufe (0 = keine) */
  helpUsed: number;
  startedDay: number;

  // ---- Kundengerät (Reparaturauftrag) ----
  /** Ticket, zu dem dieses Gerät gehört */
  ticketId?: string;
  customerName?: string;
  /** Defekte eingebaute Teile (Slot → defekt) */
  defects?: Partial<Record<SlotId, boolean>>;
  /** Herkunft eingebauter Teile: Kunde oder eigenes Lager (wird berechnet) */
  owner?: Partial<Record<SlotId, 'customer' | 'stock'>>;
  /** ausgebaute Kundenteile (liegen neben dem Gerät) */
  loose?: { componentId: string; defect: boolean }[];
  /** RAM-Ausstattung bei Anlieferung – mindestens so viel muss zurück */
  originalRamGb?: number;
}

export type Stage = 'hardware' | 'bios' | 'os' | 'drivers' | 'updates' | 'test' | 'done';

export const STAGES: { id: Stage; label: string }[] = [
  { id: 'hardware', label: 'Hardware' },
  { id: 'bios', label: 'BIOS' },
  { id: 'os', label: 'Betriebssystem' },
  { id: 'drivers', label: 'Treiber' },
  { id: 'updates', label: 'Updates' },
  { id: 'test', label: 'Funktionstest' },
  { id: 'done', label: 'Fertig' },
];

export const DEFAULT_BIOS: BiosSettings = { bootMode: 'legacy', secureBoot: false, tpm: false, xmp: false, bootFirst: 'm2-0' };

export function newBuild(id: string, day: number): PcBuild {
  return {
    id,
    name: 'Büro-PC',
    parts: {},
    posted: false,
    bios: { ...DEFAULT_BIOS },
    biosConfirmed: false,
    osOn: null,
    drivers: [],
    updated: false,
    test: null,
    helpUsed: 0,
    startedDay: day,
  };
}

export function stageOf(b: PcBuild): Stage {
  if (!b.posted) return 'hardware';
  if (!b.biosConfirmed) return 'bios';
  if (!b.osOn) return 'os';
  if (requiredDrivers(b).some((d) => !b.drivers.includes(d.id))) return 'drivers';
  if (!b.updated) return 'updates';
  if (!b.test?.passed) return 'test';
  return 'done';
}

// ---------------------------------------------------------------- Slots
export interface SlotDef {
  id: SlotId;
  label: string;
  kind: HardwareComponent['kind'];
}

export function slotsFor(b: PcBuild): SlotDef[] {
  const mb = part(b, 'mainboard');
  const pc = part(b, 'case');
  const slots: SlotDef[] = [
    { id: 'case', label: 'Gehäuse', kind: 'case' },
    { id: 'mainboard', label: 'Mainboard', kind: 'mainboard' },
    { id: 'cpu', label: 'Prozessor (CPU)', kind: 'cpu' },
    { id: 'paste', label: 'Wärmeleitpaste', kind: 'paste' },
    { id: 'cooler', label: 'CPU-Kühler', kind: 'cooler' },
  ];
  const ramNames = ['A1', 'A2', 'B1', 'B2'];
  for (let i = 0; i < (mb?.ramSlots ?? 4); i++) slots.push({ id: `ram${i}` as SlotId, label: `RAM-Slot ${ramNames[i]}`, kind: 'ram' });
  for (let i = 0; i < (mb?.m2Slots ?? 2); i++) slots.push({ id: `m2${i}` as SlotId, label: `M.2-Slot ${i + 1}`, kind: 'ssd' });
  slots.push({ id: 'gpu', label: 'PCIe x16 (Grafikkarte)', kind: 'gpu' });
  for (let i = 0; i < Math.min(2, pc?.driveBays ?? 2); i++) slots.push({ id: `sata${i}` as SlotId, label: `3,5"-Schacht ${i + 1} (SATA)`, kind: 'hdd' });
  slots.push({ id: 'psu', label: 'Netzteil', kind: 'psu' });
  for (let i = 0; i < (pc?.fanSlots ?? 3); i++) slots.push({ id: `fan${i}` as SlotId, label: `Lüfterplatz ${i + 1}`, kind: 'fan' });
  return slots;
}

export function part(b: PcBuild, slot: SlotId): HardwareComponent | undefined {
  const id = b.parts[slot];
  return id ? HARDWARE[id] : undefined;
}

export interface RuleResult {
  ok: boolean;
  error?: string;
  /** Erklärung (Lernsystem) */
  learn?: string;
}

const fail = (error: string, learn?: string): RuleResult => ({ ok: false, error, learn });

/** Prüft, ob ein Bauteil in einen Slot eingebaut werden darf. */
export function canInstall(b: PcBuild, slot: SlotId, componentId: string): RuleResult {
  const c = HARDWARE[componentId];
  if (!c) return fail('Unbekanntes Bauteil.');
  if (b.parts[slot]) return fail('Dieser Steckplatz ist bereits belegt. Baue das vorhandene Teil zuerst aus.');
  const pc = part(b, 'case');
  const mb = part(b, 'mainboard');
  const cpu = part(b, 'cpu');

  switch (slot) {
    case 'case':
      if (c.kind !== 'case') return fail('Hier gehört ein Gehäuse hin.');
      return { ok: true };
    case 'mainboard':
      if (c.kind !== 'mainboard') return fail('Hier gehört ein Mainboard hin.');
      if (!pc) return fail('Baue zuerst ein Gehäuse ein – das Mainboard wird darin verschraubt.');
      if (!pc.supportsForm?.includes(c.formFactor ?? 'ATX'))
        return fail(
          `Das ${c.formFactor}-Mainboard passt nicht in das Gehäuse „${pc.name}“ (unterstützt: ${pc.supportsForm?.join(', ')}).`,
          'Der Formfaktor legt Größe und Lochbild des Mainboards fest: ATX 30,5 × 24,4 cm, Micro-ATX 24,4 × 24,4 cm, Mini-ITX 17 × 17 cm. Größere Gehäuse nehmen kleinere Boards auf, nicht umgekehrt.',
        );
      return { ok: true };
    case 'cpu':
      if (c.kind !== 'cpu') return fail('Hier gehört ein Prozessor hin.');
      if (!mb) return fail('Ohne Mainboard gibt es keinen CPU-Sockel.');
      if (c.socket !== mb.socket)
        return fail(
          `Die CPU passt nicht in den Sockel: ${c.name} benötigt ${c.socket}, das Mainboard hat ${mb.socket}.`,
          'CPU und Mainboard müssen denselben Sockel haben. Der Sockel bestimmt Pin-Anordnung, Stromversorgung und unterstützte Chipsätze – mit Gewalt passt die CPU nicht und Pins verbiegen.',
        );
      return { ok: true };
    case 'paste':
      if (c.kind !== 'paste') return fail('Hier gehört Wärmeleitpaste hin.');
      if (!cpu) return fail('Wärmeleitpaste wird auf die eingesetzte CPU aufgetragen – baue zuerst die CPU ein.');
      if (b.parts.cooler) return fail('Der Kühler sitzt bereits. Zum Nachbessern Kühler abnehmen – dabei muss die Paste erneuert werden.');
      return { ok: true };
    case 'cooler':
      if (c.kind !== 'cooler') return fail('Hier gehört ein CPU-Kühler hin.');
      if (!cpu) return fail('Ohne CPU kann kein Kühler montiert werden.');
      if (!b.parts.paste)
        return fail(
          'Trage zuerst Wärmeleitpaste auf die CPU auf.',
          'Ohne Wärmeleitpaste bleibt zwischen CPU und Kühler eine dünne Luftschicht. Luft leitet Wärme sehr schlecht – die CPU würde in Sekunden überhitzen und sich abschalten.',
        );
      if (!c.coolerSockets?.includes(mb?.socket ?? ''))
        return fail(
          `Der ${c.name} hat keine Halterung für Sockel ${mb?.socket} (unterstützt: ${c.coolerSockets?.join(', ')}).`,
          'Jeder Kühler braucht eine passende Montagehalterung (Backplate) für den Sockel. Das steht in der Kompatibilitätsliste des Herstellers.',
        );
      if (pc?.maxCoolerHeight && (c.height ?? 0) > pc.maxCoolerHeight)
        return fail(
          `Der Kühler ist ${c.height} mm hoch, ins Gehäuse passen nur ${pc.maxCoolerHeight} mm – das Seitenteil ginge nicht mehr zu.`,
          'Vor dem Kauf eines Tower-Kühlers immer die maximale Kühlerhöhe des Gehäuses prüfen.',
        );
      return { ok: true };
    case 'gpu':
      if (c.kind !== 'gpu') return fail('Hier gehört eine Grafikkarte hin.');
      if (!mb) return fail('Die Grafikkarte steckt im PCIe-Slot des Mainboards – baue zuerst das Mainboard ein.');
      if (pc?.maxGpuLength && (c.length ?? 0) > pc.maxGpuLength)
        return fail(
          `Die Grafikkarte ist ${c.length} mm lang, im Gehäuse ist nur Platz für ${pc.maxGpuLength} mm.`,
          'Lange Grafikkarten stoßen an Laufwerkskäfige oder Frontlüfter. Die maximale GPU-Länge steht im Datenblatt des Gehäuses.',
        );
      return { ok: true };
    case 'psu':
      if (c.kind !== 'psu') return fail('Hier gehört ein Netzteil hin.');
      if (!pc) return fail('Das Netzteil wird im Gehäuse verschraubt – baue zuerst ein Gehäuse ein.');
      return { ok: true };
  }
  if (slot.startsWith('ram')) {
    if (c.kind !== 'ram') return fail('In einen RAM-Slot gehört ein Speichermodul.');
    if (!mb) return fail('RAM-Slots befinden sich auf dem Mainboard – baue zuerst das Mainboard ein.');
    if (c.ramType !== mb.ramType)
      return fail(
        `${c.ramType}-Speicher passt nicht in die ${mb.ramType}-Slots des Mainboards.`,
        'DDR4 und DDR5 haben die Einkerbung an unterschiedlichen Stellen. Das verhindert mechanisch, dass ein falsches Modul eingesteckt wird. Welcher Typ passt, legt das Mainboard fest.',
      );
    return { ok: true };
  }
  if (slot.startsWith('m2')) {
    if (c.kind !== 'ssd') return fail('In einen M.2-Slot gehört eine M.2-SSD.');
    if (!mb) return fail('Der M.2-Slot befindet sich auf dem Mainboard.');
    return { ok: true };
  }
  if (slot.startsWith('sata')) {
    if (c.kind !== 'hdd') return fail('Im 3,5"-Schacht wird eine Festplatte montiert.');
    if (!mb) return fail('Die Festplatte braucht einen SATA-Anschluss am Mainboard – baue das Mainboard zuerst ein.');
    return { ok: true };
  }
  if (slot.startsWith('fan')) {
    if (c.kind !== 'fan') return fail('Hier gehört ein Gehäuselüfter hin.');
    if (!pc) return fail('Lüfter werden ins Gehäuse geschraubt.');
    return { ok: true };
  }
  return fail('Unbekannter Steckplatz.');
}

/** Prüft, ob ein Bauteil ausgebaut werden darf (Abhängigkeiten). */
export function canRemove(b: PcBuild, slot: SlotId): RuleResult {
  if (!b.parts[slot]) return fail('Der Steckplatz ist leer.');
  const occupied = (Object.keys(b.parts) as SlotId[]).filter((s) => b.parts[s]);
  if (slot === 'case') {
    const others = occupied.filter((s) => s !== 'case');
    if (others.length) return fail('Baue zuerst alle Komponenten aus dem Gehäuse aus.');
  }
  if (slot === 'mainboard') {
    const deps = occupied.filter((s) => s === 'cpu' || s === 'gpu' || s.startsWith('ram') || s.startsWith('m2') || s.startsWith('sata'));
    if (deps.length) return fail('Auf dem Mainboard stecken noch Komponenten (CPU, RAM, SSD, Grafikkarte, Laufwerke). Baue sie zuerst aus.');
  }
  if (slot === 'cpu' && (b.parts.cooler || b.parts.paste)) return fail('Nimm zuerst den Kühler ab und entferne die Wärmeleitpaste.');
  if (slot === 'paste' && b.parts.cooler) return fail('Nimm zuerst den Kühler ab.');
  return { ok: true };
}

// ---------------------------------------------------------------- Energie
export function powerDraw(b: PcBuild): number {
  let sum = 0;
  for (const [slot, id] of Object.entries(b.parts)) {
    if (!id || slot === 'psu') continue;
    sum += HARDWARE[id]?.watts ?? 0;
  }
  return Math.round(sum);
}

export function psuWatts(b: PcBuild): number {
  return part(b, 'psu')?.watts ?? 0;
}

// ---------------------------------------------------------------- RAM
export function ramModules(b: PcBuild): { slot: number; c: HardwareComponent }[] {
  const res: { slot: number; c: HardwareComponent }[] = [];
  for (let i = 0; i < 4; i++) {
    const c = part(b, `ram${i}` as SlotId);
    if (c) res.push({ slot: i, c });
  }
  return res;
}

/** Dual-Channel, wenn beide Kanäle (A = Slot 0/1, B = Slot 2/3) belegt sind */
export function ramChannelMode(b: PcBuild): 'keiner' | 'Single-Channel' | 'Dual-Channel' {
  const mods = ramModules(b);
  if (!mods.length) return 'keiner';
  const a = mods.some((m) => m.slot < 2);
  const bb = mods.some((m) => m.slot >= 2);
  return a && bb ? 'Dual-Channel' : 'Single-Channel';
}

export function ramSpeed(b: PcBuild): number {
  const mods = ramModules(b);
  if (!mods.length) return 0;
  return Math.min(...mods.map((m) => (b.bios.xmp ? (m.c.speed ?? 0) : (m.c.baseSpeed ?? 0))));
}

export function ramTotal(b: PcBuild): number {
  return ramModules(b).reduce((a, m) => a + (m.c.capacityGb ?? 0), 0);
}

// ---------------------------------------------------------------- Laufwerke
export function drives(b: PcBuild): { slot: SlotId; boot: BiosSettings['bootFirst']; c: HardwareComponent; label: string }[] {
  const res: { slot: SlotId; boot: BiosSettings['bootFirst']; c: HardwareComponent; label: string }[] = [];
  for (const [slot, boot, label] of [
    ['m20', 'm2-0', 'M.2-Slot 1'],
    ['m21', 'm2-1', 'M.2-Slot 2'],
    ['sata0', 'sata-0', 'SATA 1'],
    ['sata1', 'sata-1', 'SATA 2'],
  ] as const) {
    const c = part(b, slot);
    if (c) res.push({ slot, boot, c, label: `${label}: ${c.name}` });
  }
  return res;
}

// ---------------------------------------------------------------- POST
export interface PostResult {
  ok: boolean;
  beeps?: string;
  error?: string;
  learn?: string;
}

/** Einschalten: Power-On Self-Test */
export function runPost(b: PcBuild): PostResult {
  const p = (s: SlotId) => part(b, s);
  if (!p('case') || !p('mainboard')) return { ok: false, error: 'Ohne Gehäuse und Mainboard lässt sich nichts einschalten.' };
  if (!p('psu'))
    return { ok: false, error: 'Nichts passiert – kein Netzteil eingebaut.', learn: 'Das Netzteil versorgt alle Komponenten. Der Einschalttaster schließt nur einen Kontakt am Mainboard, das dem Netzteil per PS_ON-Signal das Einschalten befiehlt.' };
  if (b.defects?.psu)
    return {
      ok: false,
      error: 'Nichts passiert: Der Netzteillüfter steht, keine LED leuchtet. Das Multimeter zeigt am 24-Pin-Stecker 0 V auf der +12-V-Leitung.',
      learn: 'Bleibt ein PC komplett „tot“, zuerst Stromkabel, Netzschalter am Netzteil und Steckdose prüfen. Liefert das Netzteil auch dann keine Spannung, ist es defekt und wird getauscht – Netzteile werden aus Sicherheitsgründen nicht repariert.',
    };
  if (!p('cpu'))
    return { ok: false, error: 'Die Lüfter drehen, aber es gibt kein Bild und keinen POST-Code: Es ist keine CPU eingesetzt.' };
  if (!p('cooler'))
    return {
      ok: false,
      error: 'Der PC schaltet nach wenigen Sekunden wieder ab – die CPU überhitzt, weil kein Kühler montiert ist.',
      learn: 'Moderne CPUs schützen sich selbst: Wird eine kritische Temperatur (z. B. 95–105 °C) erreicht, schaltet das System sofort ab (Thermal Shutdown).',
    };
  if (!ramModules(b).length)
    return {
      ok: false,
      beeps: '♪ lang – lang – lang (Dauerpiepen)',
      error: 'Piepcode: Kein Arbeitsspeicher erkannt.',
      learn: 'Ohne RAM kann das BIOS nicht starten. Viele Mainboards melden das mit langen Pieptönen oder einer leuchtenden DRAM-Debug-LED.',
    };
  const badRam = ramModules(b).filter((m) => b.defects?.[`ram${m.slot}` as SlotId]);
  if (badRam.length)
    return {
      ok: false,
      beeps: '♪ kurz – kurz – kurz',
      error: 'Piepcode: 3 kurze Töne – Fehler beim Speichertest. Ein eingesetztes RAM-Modul ist defekt oder sitzt nicht richtig.',
      learn: 'Bei mehreren Modulen hilft das Ausschlussverfahren (minimale Konfiguration): Alle Module bis auf eines ausbauen und einschalten. Startet der PC, ist dieses Modul in Ordnung – dann das nächste testen.',
    };
  if (!p('gpu') && !p('cpu')?.igpu)
    return {
      ok: false,
      error: `Der PC läuft, aber der Monitor bleibt schwarz: Die CPU „${p('cpu')?.name}“ hat keine integrierte Grafik und es ist keine Grafikkarte eingebaut.`,
      learn: 'CPUs mit „F“ im Namen haben keine eingebaute Grafikeinheit. Sie brauchen immer eine separate Grafikkarte – sonst gibt es kein Bildsignal.',
    };
  if (!drives(b).length)
    return {
      ok: true,
      beeps: '♪ kurz',
      error: 'Hinweis: Es ist noch kein Laufwerk eingebaut. Für die Installation des Betriebssystems wird eine SSD oder Festplatte benötigt.',
    };
  return { ok: true, beeps: '♪ kurz (POST erfolgreich)' };
}

// ---------------------------------------------------------------- Betriebssystem
export function osRequirements(b: PcBuild, target: SlotId | null): RuleResult {
  if (b.bios.bootFirst !== 'usb')
    return fail(
      'Der PC startet nicht vom Installationsstick. Im BIOS muss „USB“ an erster Stelle der Bootreihenfolge stehen.',
      'Die Bootreihenfolge legt fest, von welchem Datenträger der PC startet. Für die Installation bootet man vom USB-Stick, danach wieder vom Systemlaufwerk.',
    );
  if (b.bios.bootMode !== 'uefi')
    return fail(
      'Setup-Meldung: „Dieser PC erfüllt nicht die Systemanforderungen für NexOS 11 – UEFI-Start erforderlich.“',
      'UEFI ersetzt das alte BIOS (Legacy/CSM). NexOS 11 setzt UEFI mit GPT-Partitionierung voraus; Legacy-Boot nutzt das veraltete MBR-Schema.',
    );
  if (!b.bios.tpm)
    return fail(
      'Setup-Meldung: „TPM 2.0 nicht gefunden.“ Aktiviere das Firmware-TPM (fTPM/PTT) im BIOS.',
      'Das Trusted Platform Module speichert kryptografische Schlüssel sicher (z. B. für die Laufwerksverschlüsselung). Moderne CPUs bringen es als Firmware-TPM mit – es muss nur eingeschaltet werden.',
    );
  if (!b.bios.secureBoot)
    return fail(
      'Setup-Meldung: „Secure Boot ist deaktiviert.“',
      'Secure Boot prüft beim Start die digitale Signatur des Bootloaders. So kann sich keine Schadsoftware (Bootkit) vor dem Betriebssystem einnisten.',
    );
  if (!target) return fail('Wähle ein Ziel-Laufwerk für die Installation.');
  if (b.defects?.[target])
    return fail(
      'Die Installation bricht bei 23 % ab: „Auf das Laufwerk kann nicht geschrieben werden (0x80070570).“ Die S.M.A.R.T.-Werte zeigen viele defekte Sektoren – der Datenträger ist defekt.',
      'Startet ein Betriebssystem nicht, kann die Ursache Software (beschädigter Bootloader) oder Hardware (defekter Datenträger) sein. S.M.A.R.T. (Self-Monitoring, Analysis and Reporting Technology) liefert Hinweise wie „Reallocated Sectors“. Ein defekter Datenträger wird ersetzt – Daten vorher, wenn möglich, sichern.',
    );
  return { ok: true };
}

export function installMinutes(b: PcBuild, target: SlotId): number {
  return part(b, target)?.kind === 'hdd' ? 55 : 25;
}

// ---------------------------------------------------------------- Treiber
export interface DriverDef {
  id: string;
  name: string;
  fromUsb: boolean;
}

export function requiredDrivers(b: PcBuild): DriverDef[] {
  const list: DriverDef[] = [
    { id: 'lan', name: 'Netzwerkadapter (LAN)', fromUsb: true },
    { id: 'chipset', name: `Chipsatz ${part(b, 'mainboard')?.specs.Chipsatz ?? ''}`.trim(), fromUsb: false },
    { id: 'audio', name: 'High-Definition-Audio', fromUsb: false },
  ];
  if (part(b, 'gpu')) list.push({ id: 'gpu', name: `Grafiktreiber ${part(b, 'gpu')!.name}`, fromUsb: false });
  else list.push({ id: 'igpu', name: 'Grafiktreiber (integrierte Grafik)', fromUsb: false });
  return list;
}

/** Bootet der PC nach der Installation vom richtigen Laufwerk? */
export function bootsFromSystemDrive(b: PcBuild): RuleResult {
  if (!b.osOn) return fail('Kein Betriebssystem installiert.');
  const d = drives(b).find((x) => x.slot === b.osOn);
  if (b.bios.bootFirst === 'usb')
    return fail(
      'Nach dem Neustart startet wieder die Installation vom USB-Stick. Stelle im BIOS das Systemlaufwerk an die erste Stelle der Bootreihenfolge.',
      'Ein typischer Fehler: Der USB-Stick bleibt erstes Bootgerät, die Installation beginnt in einer Schleife von vorn.',
    );
  if (d && b.bios.bootFirst !== d.boot && b.bios.bootFirst !== 'net')
    return fail(`Das erste Bootgerät ist nicht das Systemlaufwerk (${d.label}). Stelle es im BIOS an die erste Stelle.`);
  if (b.bios.bootFirst === 'net')
    return fail('Der PC versucht per Netzwerk (PXE) zu starten und findet keinen Bootserver. Stelle das Systemlaufwerk an die erste Stelle.');
  return { ok: true };
}

// ---------------------------------------------------------------- Belastungstest
export function runStressTest(b: PcBuild): TestReport {
  const lines: TestReport['lines'] = [];
  const cpu = part(b, 'cpu')!;
  const cooler = part(b, 'cooler')!;
  const heat = cpu.watts;
  // verharzter/verstaubter Kühlerlüfter (Kundengerät): nur noch ein Bruchteil der Kühlleistung
  const cap = Math.round((cooler.coolerCapacity ?? 0) * (b.defects?.cooler ? 0.35 : 1));
  const fans = (['fan0', 'fan1', 'fan2'] as SlotId[]).filter((s) => b.parts[s]).length;
  if (heat > cap && b.defects?.cooler) {
    lines.push({
      status: 'fail',
      label: 'CPU-Temperatur',
      text: `Nach 2 Minuten 100 °C, der PC schaltet ab. Der Lüfter des ${cooler.name} dreht nur mit 600 U/min und ist stark verstaubt – der Kühler muss getauscht (oder gereinigt und neu montiert) werden.`,
    });
  } else if (heat > cap) {
    lines.push({
      status: 'fail',
      label: 'CPU-Temperatur',
      text: `100 °C – die CPU drosselt sofort (Thermal Throttling). Abwärme ${heat} W, der ${cooler.name} schafft nur ${cap} W. Ein stärkerer Kühler ist nötig.`,
    });
  } else {
    const t = Math.round(42 + 40 * (heat / cap) + (fans === 0 ? 8 : 0));
    lines.push({ status: t > 85 ? 'warn' : 'ok', label: 'CPU-Temperatur', text: `${t} °C unter Volllast (Kühler ${cap} W für ${heat} W Abwärme)` });
  }

  const draw = powerDraw(b);
  const psu = psuWatts(b);
  if (draw > psu) {
    lines.push({ status: 'fail', label: 'Netzteil', text: `Unter Last schaltet der PC ab: Bedarf ${draw} W, Netzteil liefert nur ${psu} W.` });
  } else if (draw * 1.3 > psu) {
    lines.push({ status: 'warn', label: 'Netzteil', text: `Bedarf ${draw} W bei ${psu} W Nennleistung – weniger als 30 % Reserve. Ein stärkeres Netzteil wäre sinnvoll.` });
  } else {
    lines.push({ status: 'ok', label: 'Netzteil', text: `Bedarf ${draw} W von ${psu} W (${Math.round((draw / psu) * 100)} % Auslastung)` });
  }

  const mode = ramChannelMode(b);
  const mods = ramModules(b);
  if (mods.length >= 2 && mode === 'Single-Channel') {
    lines.push({ status: 'warn', label: 'Arbeitsspeicher', text: 'Die Module laufen nur im Single-Channel-Modus. Stecke zwei Module in A2 und B2, um die Bandbreite zu verdoppeln.' });
  } else {
    lines.push({ status: 'ok', label: 'Arbeitsspeicher', text: `${ramTotal(b)} GB, ${mode}` });
  }
  const rated = Math.min(...mods.map((m) => m.c.speed ?? 0));
  if (!b.bios.xmp && rated > ramSpeed(b)) {
    lines.push({ status: 'warn', label: 'RAM-Takt', text: `Der Speicher läuft mit ${ramSpeed(b)} statt ${rated} MT/s. Aktiviere das XMP/EXPO-Profil im BIOS.` });
  } else {
    lines.push({ status: 'ok', label: 'RAM-Takt', text: `${ramSpeed(b)} MT/s` });
  }

  const sys = part(b, b.osOn!);
  if (sys?.kind === 'hdd') lines.push({ status: 'warn', label: 'Systemlaufwerk', text: 'Das Betriebssystem liegt auf einer Festplatte – Starten und Arbeiten sind spürbar langsamer als mit einer SSD.' });
  else lines.push({ status: 'ok', label: 'Systemlaufwerk', text: `${sys?.name ?? '–'} – Startzeit ca. 12 s` });

  if (fans === 0) lines.push({ status: 'warn', label: 'Gehäusebelüftung', text: 'Keine Gehäuselüfter: Die warme Luft wird kaum abtransportiert, alle Komponenten werden heißer.' });
  else lines.push({ status: 'ok', label: 'Gehäusebelüftung', text: `${fans} Gehäuselüfter` });

  const fails = lines.filter((l) => l.status === 'fail').length;
  const warns = lines.filter((l) => l.status === 'warn').length;
  const passed = fails === 0;
  const grade = !passed ? 'nicht bestanden' : warns === 0 ? 'sehr gut' : warns === 1 ? 'gut' : warns <= 3 ? 'befriedigend' : 'ausreichend';
  return { passed, grade, lines };
}

/** Wert eines fertigen PCs (Teilekosten) */
export function buildValue(b: PcBuild): number {
  return Object.values(b.parts).reduce((sum, id) => sum + (id ? (HARDWARE[id]?.price ?? 0) : 0), 0);
}

/** Bauteile eines fertigen PCs (ohne Wärmeleitpaste) */
export function buildSummary(b: PcBuild): string[] {
  const out: string[] = [];
  const p = (s: SlotId) => part(b, s);
  if (p('cpu')) out.push(p('cpu')!.name);
  if (ramTotal(b)) out.push(`${ramTotal(b)} GB ${p('mainboard')?.ramType ?? ''}`.trim());
  if (p('gpu')) out.push(p('gpu')!.name);
  for (const d of drives(b)) out.push(d.c.name);
  return out;
}

import { HARDWARE } from '@/data/hardware';
import { gameStore } from '@/state/gameStore';
import { drives, part, powerDraw, type PcBuild, type Stage } from '@/systems/pcbuild/rules';

/**
 * Drei Hilfestufen je Montageschritt (Lernsystem):
 * 1 = kleiner Hinweis, 2 = ausführliche Erklärung, 3 = konkreter Lösungsvorschlag.
 */
export function helpFor(stage: Stage, b: PcBuild): [string, string, string] {
  switch (stage) {
    case 'hardware':
      return [
        'Arbeite von innen nach außen: Gehäuse → Mainboard → CPU → Wärmeleitpaste → Kühler → RAM → SSD → Grafikkarte → Netzteil → Lüfter.',
        'Entscheidend ist der Sockel: CPU, Mainboard und Kühler müssen ihn unterstützen. Das Mainboard bestimmt außerdem den RAM-Typ (DDR4 oder DDR5) und muss vom Formfaktor ins Gehäuse passen. Das Netzteil braucht rund 30 % Reserve über dem Gesamtbedarf. Zwei RAM-Module gehören in A2 und B2 (Dual-Channel). CPUs ohne integrierte Grafik („F“-Modelle) brauchen eine Grafikkarte.',
        hardwareSolution(b),
      ];
    case 'bios':
      return [
        'NexOS 11 stellt Anforderungen an die Firmware – und vom Installationsstick muss gestartet werden.',
        'Für NexOS 11 braucht es: Boot-Modus UEFI (nicht Legacy/CSM), aktiviertes TPM 2.0 (fTPM/PTT) und Secure Boot. Damit der RAM seinen Nenntakt erreicht, aktiviert man das XMP/EXPO-Profil. Für die Installation muss „USB“ das erste Bootgerät sein.',
        'Lösung: Boot-Modus = UEFI · Secure Boot = an · TPM 2.0 = an · XMP/EXPO = an · Erstes Bootgerät = USB-Stick → „Speichern & Neustart“.',
      ];
    case 'os': {
      const d = drives(b);
      const ssd = d.find((x) => x.c.kind === 'ssd');
      return [
        'Prüfe, ob die BIOS-Einstellungen zu den Systemanforderungen passen, und wähle das schnellste Laufwerk als Ziel.',
        'Die Installation partitioniert das Ziel-Laufwerk im GPT-Schema (EFI-Systempartition, MSR, Windows-/NexOS-Partition, Wiederherstellung). Das Systemlaufwerk sollte eine SSD sein – sie ist um ein Vielfaches schneller als eine Festplatte.',
        `Lösung: Ziel-Laufwerk = ${ssd ? ssd.label : (d[0]?.label ?? 'eine SSD einbauen')} → „Installation starten“. Bei einer Fehlermeldung im BIOS UEFI, TPM, Secure Boot und USB als erstes Bootgerät einstellen.`,
      ];
    }
    case 'drivers':
      return [
        'Ohne Netzwerktreiber gibt es kein Internet – und ohne Internet keine weiteren Treiber.',
        'Nach der Installation muss der PC vom Systemlaufwerk starten, nicht mehr vom USB-Stick (sonst beginnt die Installation von vorn). Dann zuerst den LAN-Treiber vom USB-Stick installieren; die übrigen Treiber lädt der Geräte-Manager anschließend aus dem Internet.',
        'Lösung: BIOS → erstes Bootgerät = Systemlaufwerk. Danach im Geräte-Manager zuerst „Netzwerkadapter“ installieren, dann alle anderen Geräte.',
      ];
    case 'updates':
      return [
        'Ein frisch installiertes System ist nie aktuell.',
        'Updates schließen Sicherheitslücken, die seit Erscheinen des Installationsmediums bekannt wurden. Erst aktualisieren, dann an Kunden ausliefern – das gehört zu jeder professionellen Inbetriebnahme.',
        'Lösung: „Updates installieren“ klicken und den Neustart abwarten.',
      ];
    case 'test':
      return [
        'Der Belastungstest zeigt Schwachstellen bei Kühlung, Stromversorgung und Speicher.',
        'Typische Ursachen: zu schwacher Kühler (Abwärme der CPU größer als Kühlleistung), Netzteil ohne Reserve, RAM im Single-Channel-Betrieb, XMP/EXPO nicht aktiv, fehlende Gehäuselüfter. Warnungen verschlechtern die Note, Fehler lassen den Test durchfallen.',
        testSolution(b),
      ];
    default:
      return ['Der PC ist fertig.', 'Du kannst ihn fertigstellen und an einen Kunden ausliefern.', 'Klicke auf „PC fertigstellen“.'];
  }
}

function hardwareSolution(b: PcBuild): string {
  const inv = gameStore.getState().inventory;
  const has = (id: string) => (inv[id] ?? 0) > 0 || Object.values(b.parts).includes(id);
  const tips: string[] = [];
  const mb = part(b, 'mainboard');
  if (!b.parts.case) tips.push(has('case-midi') ? 'Gehäuse: Airflow M300 Midi-Tower' : 'Gehäuse im Großhandel bestellen (Midi-Tower passt für alle Boards)');
  if (!mb) tips.push(has('mb-b650') ? 'Mainboard: B650M Pro WiFi (AM5, DDR5)' : 'Mainboard bestellen, z. B. B650M Pro WiFi (AM5, DDR5)');
  const socket = mb?.socket ?? 'AM5';
  const cpus = Object.values(HARDWARE).filter((c) => c.kind === 'cpu' && c.socket === socket);
  if (!b.parts.cpu) tips.push(`CPU mit Sockel ${socket}: ${cpus.map((c) => c.name).join(' oder ')}`);
  if (!b.parts.paste) tips.push('Wärmeleitpaste auf die CPU');
  if (!b.parts.cooler) {
    const cpu = part(b, 'cpu');
    const fit = Object.values(HARDWARE).filter((c) => c.kind === 'cooler' && c.coolerSockets?.includes(socket) && (c.coolerCapacity ?? 0) >= (cpu?.watts ?? 0));
    tips.push(`Kühler: ${fit.map((c) => c.name).join(' oder ') || 'Tower-Kühler T-160'}`);
  }
  const ramType = mb?.ramType ?? 'DDR5';
  if (![0, 1, 2, 3].some((i) => b.parts[`ram${i}` as keyof PcBuild['parts']])) tips.push(`RAM: zwei ${ramType}-Module in A2 und B2`);
  if (!b.parts.m20) tips.push('SSD: NVMe-SSD in M.2-Slot 1');
  if (!b.parts.gpu && !part(b, 'cpu')?.igpu && b.parts.cpu) tips.push('Grafikkarte nötig (CPU ohne integrierte Grafik)');
  if (!b.parts.psu) tips.push(`Netzteil: mindestens ${Math.ceil((powerDraw(b) + 120) * 1.3 / 50) * 50} W`);
  if (!b.parts.fan0) tips.push('Mindestens ein Gehäuselüfter für gute Belüftung');
  tips.push('Danach „Einschalten“.');
  return `Lösung: ${tips.join(' · ')}`;
}

function testSolution(b: PcBuild): string {
  const r = b.test;
  if (!r) return 'Lösung: „Belastungstest starten“.';
  const issues = r.lines.filter((l) => l.status !== 'ok').map((l) => `${l.label}: ${l.text}`);
  return issues.length ? `Lösung: ${issues.join(' · ')}` : 'Lösung: Alles in Ordnung – PC fertigstellen.';
}

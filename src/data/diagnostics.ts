/**
 * Ergebnisse der Werkstatt-Diagnose (Prüfstand). Jedes prüfbare Bauteil hat einen
 * realistischen Testablauf mit Protokoll, Dauer und Lernhinweis.
 */
export interface DiagnosticResult {
  test: string;
  ok: boolean;
  /** Dauer in Spielminuten */
  minutes: number;
  log: string[];
  summary: string;
  learn: { topic: string; text: string };
}

export const DIAGNOSTICS: Record<string, DiagnosticResult> = {
  'ram-ddr4-8': {
    test: 'Speichertest (MemTest, 2 Durchläufe)',
    ok: false,
    minutes: 35,
    log: [
      'Modul erkannt: 8 GB DDR4-3200, SPD gelesen',
      'Test 1 – Adresstest, eigene Adresse ......... OK',
      'Test 3 – Moving Inversions (Einsen/Nullen) .. FEHLER',
      'Test 5 – Block Move ......................... FEHLER',
      'Test 7 – Random Number Sequence ............. FEHLER',
      'Fehler gesamt: 1.284 · erste Fehleradresse 0x1F3A2C40',
      'Fehlerhafte Bits: 0x00000400 (immer dasselbe Bit)',
    ],
    summary: 'Das Modul ist defekt: Ein Speicherbit kippt reproduzierbar. Das erklärt Piepcodes und Startprobleme. Das Modul muss ersetzt werden.',
    learn: {
      topic: 'RAM-Diagnose',
      text: 'Ein einzelnes, immer gleiches fehlerhaftes Bit deutet auf einen defekten Speicherchip hin. Fehler an wechselnden Adressen sprechen eher für falsche Timings, Überhitzung oder einen Kontaktfehler im Slot. Defekte Module werden ausgetauscht, nicht repariert.',
    },
  },
  'ram-ddr5-16': {
    test: 'Speichertest (MemTest, 2 Durchläufe)',
    ok: true,
    minutes: 40,
    log: [
      'Modul erkannt: 16 GB DDR5-5600, SPD gelesen, PMIC OK',
      'Test 1–10, Durchlauf 1 ........................ OK',
      'Test 1–10, Durchlauf 2 ........................ OK',
      'Fehler gesamt: 0',
    ],
    summary: 'Das Modul arbeitet fehlerfrei und kann verbaut werden.',
    learn: {
      topic: 'On-Die-ECC',
      text: 'DDR5 besitzt eine interne Fehlerkorrektur (On-Die-ECC), die Bitfehler innerhalb des Chips korrigiert. Das ersetzt aber kein echtes ECC-RAM, wie es in Servern eingesetzt wird.',
    },
  },
  'gpu-4060': {
    test: 'Belastungstest (15 Minuten Volllast)',
    ok: true,
    minutes: 20,
    log: [
      'Karte erkannt: PCIe 4.0 x8, 8 GB GDDR6',
      'Leerlauf: 34 °C, 12 W',
      'Volllast: 71 °C, 114 W, Lüfter 58 %',
      'Artefakt-Prüfung ............................ keine Fehler',
    ],
    summary: 'Die Grafikkarte ist voll funktionsfähig, Temperaturen im Normbereich.',
    learn: {
      topic: 'Grafikkarten-Test',
      text: 'Bei Belastungstests achtet man auf Temperatur, Leistungsaufnahme und Bildfehler (Artefakte). Artefakte bei Volllast deuten häufig auf defekten Grafikspeicher hin.',
    },
  },
  'mb-b650': {
    test: 'POST-Test im Prüfsystem',
    ok: true,
    minutes: 15,
    log: [
      'Prüf-CPU und Test-RAM eingesetzt',
      'Stromversorgung 24-Pin + 8-Pin ................ OK',
      'POST-Code 00 → BIOS-Setup erreicht',
      'Alle 4 DIMM-Slots und M.2-Slots erkannt',
    ],
    summary: 'Das Mainboard startet einwandfrei und erkennt alle Steckplätze.',
    learn: {
      topic: 'POST',
      text: 'Der Power-On Self-Test prüft beim Start CPU, RAM und Grafik. Viele Mainboards zeigen den Fortschritt über eine Debug-LED oder einen zweistelligen POST-Code an.',
    },
  },
  'ssd-1tb': {
    test: 'S.M.A.R.T.-Auswertung + Lesetest',
    ok: true,
    minutes: 10,
    log: [
      'Laufwerk erkannt: NVMe 1 TB, Firmware 3B2QGXA7',
      'Verbleibende Lebensdauer: 100 %',
      'Medienfehler: 0 · Temperatur: 38 °C',
      'Sequentielles Lesen: 4.870 MB/s',
    ],
    summary: 'Die SSD ist neuwertig und fehlerfrei.',
    learn: {
      topic: 'S.M.A.R.T.',
      text: 'Self-Monitoring, Analysis and Reporting Technology liefert Zustandswerte eines Laufwerks. Steigende Werte bei Medienfehlern oder neu zugewiesenen Sektoren sind ein Warnsignal – vorher Backup!',
    },
  },
  'psu-650': {
    test: 'Netzteil-Prüfung unter Last',
    ok: true,
    minutes: 15,
    log: [
      '+12 V: 12,06 V · +5 V: 5,02 V · +3,3 V: 3,32 V',
      'Restwelligkeit +12 V: 28 mV (zulässig ≤ 120 mV)',
      'Power-Good-Signal nach 220 ms',
    ],
    summary: 'Alle Spannungen liegen innerhalb der ATX-Toleranz von ±5 %.',
    learn: {
      topic: 'Netzteil-Prüfung',
      text: 'Das Power-Good-Signal meldet dem Mainboard, dass die Spannungen stabil sind. Erst danach startet die CPU. Ein Netzteil-Tester prüft genau diese Werte.',
    },
  },
};

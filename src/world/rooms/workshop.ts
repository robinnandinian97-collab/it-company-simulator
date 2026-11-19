import { PlaneGeometry, Vector3, type Object3D } from 'three';
import type { WorldContext } from '../WorldContext';
import { cableDuct, ceiling, floor, roomLights, wall } from '../structure';
import { box, group, mesh, place } from '../helpers';
import { metalShelf, officeChair, pegboard, plant, toolCabinet, workbench } from '../props/furniture';
import { keyboard, laptop, monitor, pcTower } from '../props/computers';
import { gpu, m2Ssd, mainboard, multimeter, openCase, psuUnit, ramStick, sataSsd, screwdriverSet, thermalPaste, toolbox } from '../props/hardware';
import { addDrawer, esdStrap } from '../props/misc';
import { screenMaterial } from '../materials';
import { labelTexture } from '../textures';
import { inspectHardware, openInfo } from './interact';
import { gameStore } from '@/state/gameStore';
import { HARDWARE, stockName } from '@/data/hardware';
import { DIAGNOSTICS } from '@/data/diagnostics';
import { bus, notify, sound } from '@/core/events';
import { buildPcModel } from '../props/pcModel';
import { BENCH, deviceById } from '@/systems/repair/devices';
import { buildAt, useBench } from '@/systems/company/expansion';
import { openDeviceCard } from './devices';
import { formatMoney } from '@/core/format';
import type { InfoPanelData } from '@/types/ui';

const TEST_STATION = 'teststation';

/** Testdauer inkl. Wirkung des Ausbaus "Diagnose-Software Pro" */
const testMinutes = (base: number): number => (gameStore.getState().hasUpgrade('diag-pro') ? Math.ceil(base / 2) : base);

/** Inhalt der Hardware-Lieferung (Lieferschein LS-24817) */
export const DELIVERY_CONTENTS: [string, number][] = [
  ['ssd-1tb', 2],
  ['psu-650', 1],
  ['ram-ddr5-16', 2],
];

/** PC-Werkstatt: x 13–24, z 9.5–16.5. */
export function buildWorkshop(ctx: WorldContext): void {
  const { mats, scene, collision, interaction, items } = ctx;

  floor(ctx, 13, 24, 9.5, 16.5, mats.floor('epoxy', 11, 7));
  ceiling(ctx, 13, 24, 9.5, 16.5);
  roomLights(ctx, 13, 24, 9.5, 16.5, { cols: 3, rows: 2, intensity: 10, cool: true, color: 0xf4f8ff, lights: [[16.5, 13], [21.5, 13]] });

  wall(ctx, 'x', 16.5, 13, 24, [{ at: 22.0, width: 2.4, bottom: 0.95, top: 2.5, glass: true, outside: 1 }]);
  wall(ctx, 'z', 24, 9.5, 16.5, [{ at: 14.6, width: 1.2 }]); // Tür zur Werkstatt-Erweiterung (rooms/annex.ts)
  // Brüstungskanal an der Flurwand (Strom + Netzwerk für Prüfplätze)
  cableDuct(ctx, 'x', 9.5, 19.3, 23.7, 1, 0.95, 4);

  // ---------- Hauptwerkbank (Nordwand) ----------
  const benchX = 17.5;
  const benchZ = 15.95;
  const mainBench = workbench(mats, 2.4, 0.85, 2);
  place(mainBench, scene, benchX, benchZ, Math.PI, { w: 2.4, d: 0.85, collision });
  items.addSurface(mainBench);
  const pb = pegboard(mats, 2.2, 0.9);
  pb.position.set(benchX, 1.65, 16.39);
  pb.rotation.y = Math.PI;
  scene.add(pb);

  const bench = group('benchItems');
  bench.position.set(benchX, 0.905, benchZ);
  bench.rotation.y = Math.PI;
  scene.add(bench);
  const put = (obj: Object3D, x: number, z: number, ry = 0, y = 0): Object3D => {
    obj.position.set(x, y, z);
    obj.rotation.y = ry;
    bench.add(obj);
    return obj;
  };

  const caseObj = put(openCase(mats), -0.85, -0.05, -Math.PI / 2);
  // Kleinteile auf der Werkbank (Deko): M.2- und SATA-SSD auf ESD-Schale
  box(0.2, 0.006, 0.12, mats.esdMat, 0.38, 0.003, 0.3, bench, { cast: false });
  put(m2Ssd(mats), 0.33, 0.28, 0.2, 0.006);
  put(sataSsd(mats), 0.43, 0.31, -0.1, 0.006);
  const mon = monitor(mats, 'diagnostics', 0.5);
  put(mon.group, -0.25, -0.28);
  put(keyboard(mats), 0.0, 0.2);

  // Prüfstand (Einrastpunkt für Bauteile)
  const pad = group('testPad');
  box(0.3, 0.004, 0.24, mats.yellowTool, 0, 0.002, 0, pad, { cast: false });
  box(0.27, 0.0045, 0.21, mats.esdMat, 0, 0.0025, 0, pad, { cast: false });
  mesh(new PlaneGeometry(0.2, 0.03), screenMaterial(labelTexture(['PRÜFSTAND'], { w: 512, h: 76, bg: '#e0b326', fg: '#1d1f22', accent: '', font: 48, align: 'center' })), 0, 0.0052, 0.1, pad, {
    rx: -Math.PI / 2,
    cast: false,
  });
  put(pad, -0.46, 0.13);
  items.addSurface(pad);
  pad.updateWorldMatrix(true, true);
  items.addSnapPoint(TEST_STATION, new Vector3().setFromMatrixPosition(pad.matrixWorld).setY(0.905 + 0.005), 0.18);

  // Bewegliche Bauteile
  const FLAT_HOLD = { rotation: [1.15, -0.45, 0.1] as [number, number, number], size: 0.16 };
  const hwItem = (id: string, obj: Object3D, componentId: string, learn: InfoPanelData['learn'], extra?: Partial<InfoPanelData>) =>
    items.register({ id, name: HARDWARE[componentId].name, object: obj, componentId, hold: FLAT_HOLD, inspect: () => inspectHardware(componentId, learn, extra) });

  hwItem('mainboard', put(mainboard(mats), 0.3, -0.05, 0.05), 'mb-b650', {
    topic: 'Kompatibilität',
    text: 'Der CPU-Sockel (hier AM5) bestimmt, welche Prozessoren passen. AM5-Boards unterstützen ausschließlich DDR5-RAM – ein DDR4-Modul passt mechanisch nicht in den Slot.',
  });
  hwItem('gpu', put(gpu(mats), 0.76, -0.17, -0.1), 'gpu-4060', {
    topic: 'Netzteil-Dimensionierung',
    text: 'Summe der Leistungsaufnahme aller Komponenten plus 20–30 % Reserve ergibt die sinnvolle Netzteilgröße. Außerdem müssen die passenden Stromanschlüsse (hier 8-Pin PCIe) vorhanden sein.',
  });
  const flatRam = () => {
    const g = group('ram');
    const stick = ramStick(mats);
    stick.rotation.x = -Math.PI / 2;
    stick.position.y = 0.004;
    g.add(stick);
    return g;
  };
  hwItem('ram-ddr5', put(flatRam(), 0.66, 0.18, 0.1), 'ram-ddr5-16', {
    topic: 'RAM-Generationen',
    text: 'DDR5 arbeitet mit 1,1 V statt 1,2 V (DDR4) und hat einen eigenen Spannungsregler (PMIC) auf dem Modul. Die Kerbe sitzt an anderer Position als bei DDR4 – Verwechslung ist mechanisch ausgeschlossen.',
  });
  hwItem('ram-ddr4', put(flatRam(), 0.86, 0.2, -0.15), 'ram-ddr4-8', {
    topic: 'Fehlerbild Piepcodes',
    text: 'Viele BIOS-Hersteller melden RAM-Fehler mit Piepcodes, z. B. dreimal kurz bei AMI-BIOS. Erste Maßnahme: Module neu einsetzen und einzeln testen – zum Beispiel hier auf dem Prüfstand.',
  });

  items.register({
    id: 'multimeter',
    name: 'Multimeter',
    object: put(multimeter(mats), 1.07, -0.1, 0.2),
    inspect: () => {
      gameStore.getState().trackInspect('hw:multimeter');
      openInfo({
        title: 'Digitalmultimeter',
        subtitle: 'CAT III 600 V',
        tag: 'Werkzeug',
        sections: [
          {
            heading: 'ATX-Spannungen (Sollwerte)',
            rows: [
              { label: '+12 V (gelb)', value: '11,40 – 12,60 V (±5 %)' },
              { label: '+5 V (rot)', value: '4,75 – 5,25 V (±5 %)' },
              { label: '+3,3 V (orange)', value: '3,14 – 3,47 V (±5 %)' },
              { label: '+5 V SB (lila)', value: 'Standby-Spannung, liegt immer an' },
            ],
          },
        ],
        learn: {
          topic: 'Arbeitssicherheit',
          text: 'Netzteile niemals öffnen – die Kondensatoren können auch nach dem Ausstecken lebensgefährliche Spannung führen. Messungen nur an den Ausgangssteckern durchführen.',
        },
      });
    },
  });
  items.register({
    id: 'paste',
    name: 'Wärmeleitpaste',
    object: put(thermalPaste(mats), 0.3, 0.27, 0.4),
    hold: { size: 0.09 },
    inspect: () =>
      openInfo({
        title: 'Wärmeleitpaste',
        subtitle: 'Spritze 4 g, Wärmeleitfähigkeit 8,5 W/(m·K)',
        tag: 'Verbrauchsmaterial',
        sections: [{ heading: 'Anwendung', text: 'Eine erbsengroße Menge in die Mitte des Heatspreaders geben. Der Anpressdruck des Kühlers verteilt die Paste gleichmäßig.' }],
        learn: {
          topic: 'Wärmeleitung',
          text: 'Wärmeleitpaste füllt mikroskopische Unebenheiten zwischen CPU und Kühler. Zu viel Paste wirkt wie eine Isolierschicht – weniger ist mehr.',
        },
      }),
  });

  // ---------- Diagnose-PC ----------
  interaction.register({
    id: 'diag-pc',
    object: mon.group,
    name: 'Diagnose-PC',
    prompt: 'Diagnose-Software öffnen',
    onInteract: () => openDiagnostics(),
  });

  const openDiagnostics = (): void => {
    const onPad = items.itemAtSnap(TEST_STATION);
    const result = onPad?.componentId ? DIAGNOSTICS[onPad.componentId] : undefined;
    if (!onPad) {
      openInfo({
        title: 'HW-Diagnose 3.2',
        subtitle: 'Werkstatt-PC',
        tag: 'Diagnose',
        sections: [
          { heading: 'Prüfstand', rows: [{ label: 'Status', value: 'leer', status: 'muted' }] },
          { heading: 'Anleitung', list: ['Bauteil aufheben (E)', 'Auf den gelben Prüfstand legen (E) – der Ring wird grün', 'Hier den passenden Test starten'] },
        ],
      });
      return;
    }
    if (!result) {
      openInfo({
        title: 'HW-Diagnose 3.2',
        tag: 'Diagnose',
        sections: [{ heading: 'Prüfstand', rows: [{ label: onPad.name, value: 'Kein prüfbares Bauteil', status: 'warn' }] }],
      });
      return;
    }
    const tested = gameStore.getState().hasFlag(`tested:${onPad.componentId}`);
    openInfo({
      title: 'HW-Diagnose 3.2',
      subtitle: `Prüfling: ${onPad.name}`,
      tag: 'Diagnose',
      sections: [
        {
          heading: 'Bereit',
          rows: [
            { label: 'Test', value: result.test },
            { label: 'Dauer', value: `ca. ${testMinutes(result.minutes)} Minuten` },
            { label: 'Bereits geprüft', value: tested ? 'ja' : 'nein', status: tested ? 'ok' : 'muted' },
          ],
        },
      ],
      actions: [
        {
          label: tested ? 'Test wiederholen' : 'Test starten',
          primary: true,
          onClick: () => {
            runTest(onPad.componentId!, onPad.name);
          },
        },
      ],
    });
  };

  const runTest = (componentId: string, name: string): void => {
    const r = DIAGNOSTICS[componentId];
    const s = gameStore.getState();
    const minutes = testMinutes(r.minutes);
    s.advanceMinutes(minutes);
    s.setFlag(`tested:${componentId}`);
    s.trackInspect(`hw:${componentId}`);
    sound(r.ok ? 'beepOk' : 'beepDeny');
    openInfo({
      title: r.ok ? 'Test bestanden' : 'Fehler gefunden',
      subtitle: `${name} · ${r.test} · ${minutes} Min.`,
      tag: r.ok ? 'OK' : 'Defekt',
      sections: [
        { heading: 'Protokoll', list: r.log },
        { heading: 'Ergebnis', rows: [{ label: 'Bewertung', value: r.summary, status: r.ok ? 'ok' : 'error' }] },
      ],
      learn: r.learn,
    });
  };

  place(officeChair(mats, mats.fabricGrey), scene, 17.3, 15.0, Math.PI + 0.25);

  // ---------- Schublade der Werkbank: ESD-Armband + Schraubendreher ----------
  const benchDrawer = addDrawer(ctx, mainBench, {
    id: 'workbench',
    name: 'Werkbank-Schublade',
    x: 2.4 / 2 - 0.35,
    y: 0.78,
    z: (0.85 - 0.12) / 2 + 0.002,
    w: 0.46,
    h: 0.12,
    depth: 0.6,
    front: mats.steelGrey,
  });
  const strap = esdStrap(mats);
  strap.position.set(-0.08, 0, 0.1);
  benchDrawer.contents.add(strap);
  const drivers = screwdriverSet(mats);
  drivers.position.set(0.02, 0, -0.12);
  benchDrawer.contents.add(drivers);
  items.register({
    id: 'esd-strap',
    name: 'ESD-Armband',
    object: strap,
    enabled: () => benchDrawer.isOpen,
    hold: { size: 0.1 },
    inspect: () => {
      gameStore.getState().trackInspect('hw:esd');
      openInfo({
        title: 'ESD-Armband',
        subtitle: 'mit 1-MΩ-Schutzwiderstand und Krokodilklemme',
        tag: 'Werkzeug',
        sections: [{ heading: 'Anwendung', text: 'Am Handgelenk tragen und die Klemme an die Erdung der ESD-Matte oder an das blanke Metall des (ausgeschalteten, aber geerdeten) Gehäuses anschließen.' }],
        learn: {
          topic: 'ESD-Schutz',
          text: 'Der Widerstand im Kabel sorgt dafür, dass sich eine Ladung langsam abbaut und schützt den Träger bei versehentlichem Kontakt mit Netzspannung.',
        },
      });
    },
  });
  items.register({
    id: 'screwdrivers',
    name: 'Schraubendreher-Set',
    object: drivers,
    enabled: () => benchDrawer.isOpen,
    hold: { size: 0.12 },
    inspect: () =>
      openInfo({
        title: 'Schraubendreher-Set',
        tag: 'Werkzeug',
        sections: [{ heading: 'Inhalt', list: ['Kreuzschlitz PH0, PH1, PH2', 'Schlitz 3 mm', 'Torx T8'] }],
        learn: { topic: 'Schrauben im PC', text: 'Gehäuse und Netzteil nutzen meist 6-32-UNC-Schrauben, Laufwerke und Mainboard-Abstandshalter M3. M.2-SSDs werden mit einer kleinen M2-Schraube befestigt.' },
      }),
  });

  interaction.register({
    id: 'hw-case',
    object: caseObj,
    name: 'Offenes PC-Gehäuse',
    prompt: 'Gehäuse untersuchen',
    onInteract: () =>
      inspectHardware(
        'case-atx',
        {
          topic: 'Fehlersuche',
          text: 'Systematisch vorgehen: 1. Strom (Netzteil, Kabel), 2. POST-Signale (Piepcodes, Debug-LEDs), 3. minimale Konfiguration (CPU, ein RAM-Modul, Onboard-Grafik), dann Komponente für Komponente ergänzen.',
        },
        {
          sections: [
            {
              heading: 'Befund',
              rows: [
                { label: 'Netzteil', value: '500 W, Lüfter dreht nicht', status: 'error' },
                { label: 'Mainboard-LED', value: 'aus', status: 'warn' },
                { label: 'RAM', value: '2 × 8 GB DDR4 gesteckt' },
              ],
            },
          ],
        },
      ),
  });

  // ---------- Werkzeugwagen mit Werkzeugkoffer ----------
  const cab = toolCabinet(mats);
  place(cab, scene, 20.4, 15.9, Math.PI, { w: 0.7, d: 0.46, collision });
  items.addSurface(cab);
  const tb = toolbox(mats);
  tb.position.set(0, 0.945, 0);
  cab.add(tb);
  items.register({
    id: 'toolbox',
    name: 'Werkzeugkoffer',
    object: tb,
    hold: { offset: [0.2, -0.36, -0.55], rotation: [0.15, -0.3, 0], size: 0.22 },
    inspect: () => {
      gameStore.getState().trackInspect('hw:toolbox');
      openInfo({
        title: 'Werkzeugkoffer IT-Service',
        tag: 'Werkzeug',
        sections: [
          {
            heading: 'Inhalt',
            list: [
              'Kreuzschlitz-Schraubendreher PH0, PH1, PH2',
              'Torx-Bits T6–T10 (Notebooks)',
              'Crimpzange RJ45 + Abisolierer',
              'LSA-Anlegewerkzeug für Patchfelder',
              'Kabeltester (Durchgang, Verdrahtung, Länge)',
              'Isopropanol, Kabelbinder, Klettband',
            ],
          },
        ],
        learn: {
          topic: 'ESD-Schutz',
          text: 'Elektrostatische Entladung kann Bauteile zerstören, ohne dass man es merkt. Vor Arbeiten an offener Hardware: ESD-Armband anlegen, auf ESD-Matte arbeiten und Komponenten nur an den Kanten anfassen.',
        },
      });
    },
  });

  // ---------- Reparatur-Werkbank Ostwand ----------
  const repairBench = workbench(mats, 2.4, 0.85);
  place(repairBench, scene, 23.5, 12.0, -Math.PI / 2, { w: 2.4, d: 0.85, collision });
  items.addSurface(repairBench);
  const repair = group('repairItems');
  repair.position.set(23.5, 0.905, 12.0);
  repair.rotation.y = -Math.PI / 2;
  scene.add(repair);
  const old1 = pcTower(mats, { glass: false, h: 0.4, color: 'white' });
  old1.position.set(-0.7, 0, -0.05);
  old1.rotation.y = -Math.PI / 2 + 0.2;
  const old2 = pcTower(mats, { glass: false, h: 0.42 });
  old2.position.set(-0.25, 0, -0.1);
  old2.rotation.y = -Math.PI / 2 - 0.1;
  const oldPcs = group('oldPcs');
  oldPcs.add(old1, old2);
  repair.add(oldPcs);
  const lap = laptop(mats, 'terminal');
  lap.position.set(1.0, 0, 0.05);
  lap.rotation.y = 0.2;
  repair.add(lap);

  // ---------- Montageplatz (PC-Building) ----------
  const station = group('montage');
  station.position.set(0.38, 0, 0.0);
  repair.add(station);
  box(0.62, 0.003, 0.5, mats.esdMat, 0, 0.0015, 0, station, { cast: false });
  mesh(new PlaneGeometry(0.3, 0.045), screenMaterial(labelTexture(['MONTAGEPLATZ'], { w: 512, h: 76, bg: '#3d6b8a', fg: '#e8eef6', accent: '', font: 46, align: 'center' })), 0, 0.0035, 0.21, station, {
    rx: -Math.PI / 2,
    cast: false,
  });
  // Einrastpunkt für Kundengeräte aus der Geräteannahme (Reparatur am Montageplatz)
  items.addSnapPoint('montage', new Vector3(BENCH.x, BENCH.y, BENCH.z), 0.3);
  const modelHolder = group('pcModelHolder');
  modelHolder.rotation.y = -Math.PI / 2; // offene Seite zum Spieler
  modelHolder.position.set(0, 0.004, -0.02);
  station.add(modelHolder);
  let modelKey = '';
  const syncModel = () => {
    // Bau am ersten Montageplatz (bei zwei Plätzen ggf. der geparkte)
    const b = buildAt(gameStore.getState(), 'main');
    const key = b ? JSON.stringify(b.parts) : '';
    if (key === modelKey) return;
    modelKey = key;
    modelHolder.clear();
    modelHolder.add(buildPcModel(mats, b));
    interaction.forceRefresh();
  };
  syncModel();
  gameStore.subscribe(syncModel);
  interaction.register({
    id: 'pc-montage',
    object: station,
    name: 'Montageplatz',
    prompt: () => {
      if (buildAt(gameStore.getState(), 'main')) return 'PC-Montage fortsetzen';
      return items.itemAtSnap('montage') && deviceById(items.itemAtSnap('montage')!.id) ? 'Kundengerät untersuchen' : 'Neuen PC zusammenbauen';
    },
    onInteract: () => {
      useBench('main');
      const onBench = items.itemAtSnap('montage');
      // Kundengerät aus der Geräteannahme auf dem Montageplatz → Gerätekarte (Diagnose bzw. PC-Montage öffnen)
      if (!gameStore.getState().pcBuild && onBench && deviceById(onBench.id)) return openDeviceCard(onBench.id);
      bus.emit('ui:open-pcbuild', {});
    },
    // Kundengerät in der Hand: direkt auf den Montageplatz stellen
    whileHolding: (heldId) =>
      deviceById(heldId)
        ? {
            prompt: 'Kundengerät auf den Montageplatz stellen',
            run: () => {
              if (buildAt(gameStore.getState(), 'main')) return notify('Der Montageplatz ist belegt. Stelle den aktuellen PC fertig.', 'warning', 'Nicht möglich');
              if (items.itemAtSnap('montage')) return notify('Auf dem Montageplatz steht bereits ein Gerät.', 'warning', 'Nicht möglich');
              items.placeHeldAt(BENCH.x, BENCH.y, BENCH.z, 0);
            },
          }
        : undefined,
  });
  interaction.register({
    id: 'old-pcs',
    object: oldPcs,
    name: 'Altgeräte',
    prompt: 'Altgeräte begutachten',
    onInteract: () => {
      gameStore.getState().trackInspect('hw:oldpcs');
      openInfo({
        title: 'Altgeräte zur Entsorgung',
        subtitle: '2 Desktop-PCs, Baujahr 2014/2016',
        tag: 'Hardware',
        sections: [
          {
            heading: 'Zustand',
            rows: [
              { label: 'PC 1', value: 'Core i5 4. Gen., 8 GB DDR3, HDD 500 GB', status: 'muted' },
              { label: 'PC 2', value: 'Core i3 6. Gen., 4 GB DDR4, HDD 1 TB', status: 'muted' },
              { label: 'Datenträger', value: 'noch nicht gelöscht', status: 'warn' },
            ],
          },
        ],
        learn: {
          topic: 'Datenschutz & Entsorgung',
          text: 'Vor der Entsorgung müssen Datenträger sicher gelöscht oder physisch vernichtet werden (DIN 66399 legt Schutzklassen und Sicherheitsstufen fest). Die Geräte selbst gehören nach ElektroG zum zertifizierten Recycling – nicht in den Hausmüll.',
        },
      });
    },
  });

  // ---------- Ersatzteillager ----------
  const shelf = metalShelf(mats, 1.2, 1.9, 0.5, 21);
  place(shelf, scene, 13.38, 15.3, Math.PI / 2, { w: 1.2, d: 0.5, collision });
  const shelf2 = metalShelf(mats, 1.2, 1.9, 0.5, 22);
  place(shelf2, scene, 13.38, 11.0, Math.PI / 2, { w: 1.2, d: 0.5, collision });
  items.addSurface(shelf2);
  const showStock = () => {
    const inv = gameStore.getState().inventory;
    const rows = Object.entries(inv)
      .filter(([, n]) => n > 0)
      .map(([id, n]) => ({
        label: stockName(id),
        value: `${n} Stück${HARDWARE[id] ? ` · Wert ${formatMoney(HARDWARE[id].price * n)}` : ''}`,
      }));
    openInfo({
      title: 'Ersatzteillager',
      subtitle: 'Aktueller Bestand',
      tag: 'Inventar',
      sections: [
        rows.length ? { heading: 'Bestand', rows } : { heading: 'Bestand', text: 'Das Lager ist leer.' },
        { heading: 'Hinweis', text: 'Getragene Bauteile kannst du hier mit E einlagern. Eingelagerte Teile stehen später für Reparaturen und den PC-Bau zur Verfügung.' },
      ],
      learn: {
        topic: 'Lagerhaltung',
        text: 'Ein gepflegter Lagerbestand mit Mindestmengen verhindert Wartezeiten beim Kunden. In der Praxis werden Bauteile mit Inventarnummer, Seriennummer und Lagerort im Warenwirtschaftssystem erfasst.',
      },
    });
  };
  interaction.register({
    id: 'parts-shelf',
    object: shelf,
    name: 'Ersatzteillager',
    prompt: 'Lagerbestand prüfen',
    onInteract: showStock,
    whileHolding: (heldId) => {
      if (heldId === 'delivery-box') {
        return {
          prompt: 'Lieferung einlagern',
          run: () => {
            items.consume('delivery-box');
            const s = gameStore.getState();
            for (const [id, n] of DELIVERY_CONTENTS) s.addInventory(id, n);
            s.setFlag('delivery-stored');
            sound('store');
            notify(DELIVERY_CONTENTS.map(([id, n]) => `${n}× ${stockName(id)}`).join(', '), 'success', 'Lieferung eingelagert');
          },
        };
      }
      const held = items.held;
      if (held?.componentId) {
        return {
          prompt: `${held.name} einlagern`,
          run: () => {
            items.consume(held.id);
            gameStore.getState().addInventory(held.componentId!, 1);
            sound('store');
            notify(`${held.name} liegt jetzt im Ersatzteillager.`, 'info', 'Eingelagert');
          },
        };
      }
      return undefined;
    },
  });

  // ---------- Kundengeräte am Boden ----------
  for (const [i, x] of [15.0, 15.35, 15.7].entries()) {
    const t = pcTower(mats, { glass: i === 1, h: 0.44, color: i === 2 ? 'white' : 'black' });
    place(t, scene, x, 9.95, 0);
  }
  collision.addCentered(15.35, 9.95, 1.0, 0.5, 'pcs');
  // ausgebautes Netzteil daneben (Deko)
  place(psuUnit(mats), scene, 16.05, 9.85, 0.3);
  place(plant(mats, 'snake', 31), scene, 23.5, 16.0, 0, { w: 0.36, d: 0.36, collision });
}

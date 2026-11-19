import {
  Color,
  DoubleSide,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type MeshStandardMaterialParameters,
  type Texture,
} from 'three';
import * as T from './textures';
import { registerDetail, type DetailOptions } from './textures';

/**
 * Zentrale Material-Bibliothek (PBR: Farbe, Rauheit, Metallanteil). Materialien werden einmal
 * erzeugt und geteilt, damit Speicher und Draw-State-Wechsel gering bleiben.
 * Oberflächen mit Textur erhalten über `registerDetail` ab Texturqualität „Hoch“ Normal- und
 * Rauheitskarten (Fugen, Maserung, Gebrauchsspuren).
 */
export type Materials = ReturnType<typeof createMaterials>;

const std = (color: number | string, roughness = 0.7, metalness = 0, extra: MeshStandardMaterialParameters = {}) =>
  new MeshStandardMaterial({ color: new Color(color), roughness, metalness, ...extra });

/** Material mit Oberflächentextur und Detailkarten */
const detailed = (color: number | string, map: Texture, roughness: number, metalness: number, detail: DetailOptions, extra: MeshStandardMaterialParameters = {}) =>
  registerDetail(std(color, roughness, metalness, { map, ...extra }), detail);

/** HDR-Farbe (> 1) für selbstleuchtende Flächen – erzeugt mit „Effekte“ ein Leuchten (Bloom) */
const hdr = (color: number, k: number) => new Color(color).multiplyScalar(k);

export function createMaterials() {
  const textures = {
    wood: T.woodFloor(),
    carpet: T.carpet(58),
    carpetBlue: T.carpet(46),
    epoxy: T.epoxyFloor(),
    raised: T.raisedFloor(),
    ceiling: T.ceilingTiles(),
    plaster: T.wallPlaster(222, 223, 225),
    plasterWarm: T.wallPlaster(230, 224, 214),
    plasterServer: T.wallPlaster(150, 160, 172),
    plasterAccent: T.wallPlaster(34, 46, 62),
    veneer: T.woodVeneer(),
    fabric: T.fabricWeave(),
    brushed: T.brushedMetal(),
    plastic: T.plasticGrain(),
    keyboard: T.keyboardTop(),
    pcb: T.pcbTexture(),
    pcbDark: T.pcbTexture('#151a1f'),
  };
  const rep = (t: Texture, x: number, y: number) => T.repeatTexture(t, x, y);

  const ledMaterial = (color: number, intensity = 2.4) =>
    new MeshStandardMaterial({ color, emissive: color, emissiveIntensity: intensity, roughness: 0.35 });

  // Feinstruktur für Kunststoffe/Metalle (geteilt, dezente Normalkarte)
  const plasticMap = rep(textures.plastic, 2, 2);
  const brushedMap = rep(textures.brushed, 1, 1);
  const fabricMap = rep(textures.fabric, 4, 4);

  return {
    textures,
    /** Bodenmaterial mit passender Wiederholung zur Raumgröße */
    floor(kind: 'wood' | 'carpet' | 'carpetBlue' | 'epoxy' | 'raised', w: number, d: number) {
      const tile = { wood: 2, carpet: 2, carpetBlue: 2, epoxy: 4, raised: 2.4 }[kind];
      const rough = { wood: 0.5, carpet: 0.95, carpetBlue: 0.95, epoxy: 0.38, raised: 0.55 }[kind];
      const detail: DetailOptions = {
        wood: { normal: 0.55, rough: [0.3, 0.62] as [number, number] },
        carpet: { normal: 1.6, rough: [0.86, 1] as [number, number] },
        carpetBlue: { normal: 1.6, rough: [0.86, 1] as [number, number] },
        epoxy: { normal: 0.22, rough: [0.38, 0.68] as [number, number], roughBright: true },
        raised: { normal: 1.4, rough: [0.3, 0.75] as [number, number] },
      }[kind];
      return registerDetail(
        new MeshStandardMaterial({
          map: rep(textures[kind], w / tile, d / tile),
          roughness: rough,
          metalness: kind === 'raised' ? 0.15 : 0,
        }),
        detail,
      );
    },
    ceiling(w: number, d: number) {
      return registerDetail(new MeshStandardMaterial({ map: rep(textures.ceiling, w / 2.5, d / 2.5), roughness: 0.95 }), { normal: 0.35, rough: [0.85, 1] });
    },

    // Wände: Texturkoordinaten in Metern (helpers.boxGeoUV, 1 Wiederholung je 1,2 m)
    wall: detailed(0xe2e2e2, textures.plaster, 0.9, 0, { normal: 0.55, rough: [0.78, 0.96] }),
    wallWarm: detailed(0xe6e6e6, textures.plasterWarm, 0.9, 0, { normal: 0.55, rough: [0.78, 0.96] }),
    wallAccent: detailed(0xffffff, textures.plasterAccent, 0.85, 0, { normal: 0.5, rough: [0.7, 0.92] }),
    wallServer: detailed(0xffffff, textures.plasterServer, 0.85, 0, { normal: 0.55, rough: [0.72, 0.94] }),
    baseboard: std(0x2a2e33, 0.5, 0, { map: plasticMap }),
    // Zargen/Fensterrahmen: pulverbeschichtet, glatt (schmale, lange Flächen – keine Strukturtextur)
    doorFrame: std(0x3a4049, 0.45, 0.5),
    doorLeaf: detailed(0xf3f2ee, plasticMap, 0.42, 0, { normal: 0.35, rough: [0.35, 0.55] }),
    glass: new MeshStandardMaterial({
      color: 0xbcd6e8,
      roughness: 0.04,
      metalness: 0.1,
      transparent: true,
      opacity: 0.2,
      side: DoubleSide,
      depthWrite: false,
      envMapIntensity: 1.8,
    }),
    frosted: new MeshStandardMaterial({ color: 0xe8eef4, roughness: 0.3, transparent: true, opacity: 0.55, envMapIntensity: 1.2 }),

    // Möbel
    deskTop: detailed(0xeeece6, plasticMap, 0.42, 0, { normal: 0.25, rough: [0.32, 0.5] }),
    deskOak: detailed(0xffffff, rep(textures.veneer, 1, 1), 0.48, 0, { normal: 0.7, rough: [0.38, 0.62] }),
    deskFrame: detailed(0x2b2f35, brushedMap, 0.38, 0.75, { normal: 0.3, rough: [0.28, 0.5], roughBright: true }),
    metalDark: detailed(0x30353d, brushedMap, 0.42, 0.7, { normal: 0.3, rough: [0.32, 0.55], roughBright: true }),
    metalLight: detailed(0xb9bec6, brushedMap, 0.32, 0.9, { normal: 0.3, rough: [0.22, 0.42], roughBright: true }),
    aluminum: detailed(0xcdd1d6, brushedMap, 0.28, 0.92, { normal: 0.25, rough: [0.18, 0.38], roughBright: true }),
    steelGrey: detailed(0x6c737d, brushedMap, 0.45, 0.65, { normal: 0.3, rough: [0.35, 0.6], roughBright: true }),
    plasticBlack: detailed(0x16181b, plasticMap, 0.5, 0, { normal: 0.35, rough: [0.4, 0.62] }),
    plasticGrey: detailed(0x5d636c, plasticMap, 0.55, 0, { normal: 0.35, rough: [0.45, 0.65] }),
    plasticWhite: detailed(0xeceeef, plasticMap, 0.45, 0, { normal: 0.3, rough: [0.35, 0.55] }),
    /** Hochglanz (Monitorrahmen, Klavierlack-Fronten) */
    plasticGloss: std(0x0d0e10, 0.18, 0, { envMapIntensity: 1.4 }),
    fabricDark: detailed(0x2a3343, fabricMap, 0.95, 0, { normal: 1.5, rough: [0.9, 1] }),
    fabricBlue: detailed(0x30507c, fabricMap, 0.95, 0, { normal: 1.5, rough: [0.9, 1] }),
    fabricGrey: detailed(0x6d727a, fabricMap, 0.95, 0, { normal: 1.5, rough: [0.9, 1] }),
    leather: std(0x23262b, 0.55, 0, { map: plasticMap }),
    rubber: std(0x111214, 0.9),
    potWhite: std(0xf0efe9, 0.45),
    soil: std(0x3b2a1e, 1),
    leaf: std(0x3f7a3a, 0.6, 0, { side: DoubleSide }),
    leafDark: std(0x2d5e2f, 0.65, 0, { side: DoubleSide }),
    paper: std(0xf7f7f4, 0.9),
    cardboard: std(0xa77b4f, 0.92),
    redTool: std(0xb3262b, 0.38, 0.25),
    yellowTool: std(0xe0b326, 0.45),
    blueAccent: std(0x2f6fd6, 0.4, 0.2),
    whiteboard: std(0xeeeeee, 0.32, 0, { envMapIntensity: 1.2 }),
    esdMat: std(0x3d6b8a, 0.9),
    pegboard: std(0xcbb894, 0.8),
    copper: std(0xb87333, 0.3, 1),
    gold: std(0xd4a53c, 0.28, 1),
    pcb: new MeshStandardMaterial({ map: textures.pcb, roughness: 0.55 }),
    pcbDark: new MeshStandardMaterial({ map: textures.pcbDark, roughness: 0.55 }),
    keyboard: new MeshStandardMaterial({ map: textures.keyboard, roughness: 0.65 }),
    rackBlack: detailed(0x1a1d22, plasticMap, 0.5, 0.45, { normal: 0.3, rough: [0.42, 0.6] }),
    serverFront: std(0x2a2f37, 0.42, 0.6),
    serverMesh: std(0x3b414b, 0.6, 0.6),
    cableBlue: std(0x2f7de1, 0.45),
    cableYellow: std(0xe5c23a, 0.45),
    cableGreen: std(0x3fae5a, 0.45),
    cableRed: std(0xd2423c, 0.45),
    cableGrey: std(0x9aa0a8, 0.5),
    cableBlack: std(0x141518, 0.5),
    screenOff: new MeshStandardMaterial({ color: 0x050608, roughness: 0.08, metalness: 0, envMapIntensity: 1.2 }),

    // Licht & LEDs
    lightPanel: new MeshBasicMaterial({ color: hdr(0xffffff, 2.6) }),
    lightPanelCool: new MeshBasicMaterial({ color: hdr(0xdbeaff, 2.6) }),
    ledGreen: ledMaterial(0x30ff6a),
    ledBlue: ledMaterial(0x3b8cff),
    ledAmber: ledMaterial(0xffa31a),
    ledRed: ledMaterial(0xff3b30),
    ledWhite: ledMaterial(0xe8f0ff, 1.6),
    /** LEDs, die zur Laufzeit blinken (Netzwerk-/Festplattenaktivität, siehe World.update) */
    ledBlinkA: ledMaterial(0x30ff6a),
    ledBlinkB: ledMaterial(0x30ff6a),
    ledBlinkC: ledMaterial(0xffa31a),
    ledBlinkD: ledMaterial(0x3b8cff),
    ledBlinkE: ledMaterial(0x30ff6a),
    /** RGB-Beleuchtung (Lüfter, Leisten) – Farbe läuft langsam durch (World.update) */
    rgbGlow: new MeshStandardMaterial({ color: 0x1a2a55, emissive: 0x4f7dff, emissiveIntensity: 1.8, roughness: 0.4 }),
    exitSign: new MeshBasicMaterial({ color: hdr(0x18c45a, 1.6) }),
  };
}

/** Unbeleuchtete Materialien für Bildschirme/Schilder – Helligkeit folgt der Nachbearbeitung (World) */
export const screenMaterials = new Set<MeshBasicMaterial>();

/** Unbeleuchtetes Material für Bildschirme/Schilder mit Textur */
export const screenMaterial = (map: Texture): MeshBasicMaterial => {
  const m = new MeshBasicMaterial({ map, toneMapped: false });
  screenMaterials.add(m);
  return m;
};

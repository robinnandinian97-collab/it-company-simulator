/**
 * Fahrzeugklassen (rein, ohne Three.js): Maße und Formmerkmale – genutzt vom Fahrzeuggenerator (carShape.ts),
 * von Parkplätzen/Kollision (streetFurniture.ts) und vom Verkehr. Eigenständige Designs, keine Markenkopien.
 */
export type CarClass = 'kleinwagen' | 'limousine' | 'kombi' | 'suv' | 'sport' | 'luxus' | 'transporter' | 'kastenwagen' | 'hochdach' | 'pickup';
export const CAR_CLASSES: CarClass[] = ['kleinwagen', 'limousine', 'kombi', 'suv', 'sport', 'luxus', 'transporter', 'kastenwagen', 'hochdach', 'pickup'];
export type CarPart = 'paint' | 'glass' | 'trim' | 'chrome' | 'dark' | 'head' | 'tail' | 'indL' | 'indR' | 'plate' | 'interior' | 'display' | 'tire' | 'rim';

export type RearStyle = 'stufe' | 'fliess' | 'schraeg' | 'steil' | 'kasten' | 'pritsche';

export interface CarSpec {
  label: string;
  l: number;
  w: number;
  /** Dachhöhe */
  h: number;
  wheelR: number;
  /** Abstand Vorderachse von der Front, Hinterachse vom Heck */
  ovF: number;
  ovR: number;
  /** Höhe der Front (Oberkante Stoßfänger) und der Motorhaube an der Scheibe */
  nose: number;
  cowl: number;
  /** Gürtellinie (Unterkante der Seitenscheiben) */
  belt: number;
  /** Fuß der Frontscheibe (Abstand von der Front) und Länge der Scheibenneigung */
  ws: number;
  wsRun: number;
  /** Heckform, Ende des Dachs (Abstand vom Heck), Heckklappenhöhe */
  rear: RearStyle;
  roofEnd: number;
  deck: number;
  /** Bodenfreiheit, Kantigkeit (Superellipsen-Exponent), Einzug der Dachlinie */
  sill: number;
  boxy: number;
  tumble: number;
  doors: 2 | 4 | 5;
  chrome: boolean;
  /** Dachreling, Endrohre, Laderaum ohne Fenster */
  rails?: boolean;
  exhaust?: number;
  panelVan?: boolean;
}

export const CAR_SPECS: Record<CarClass, CarSpec> = {
  kleinwagen: { label: 'Kleinwagen', l: 3.95, w: 1.76, h: 1.48, wheelR: 0.31, ovF: 0.72, ovR: 0.62, nose: 0.68, cowl: 0.92, belt: 0.95, ws: 1.02, wsRun: 0.78, rear: 'steil', roofEnd: 0.32, deck: 0.98, sill: 0.17, boxy: 4.2, tumble: 0.15, doors: 5, chrome: false },
  limousine: { label: 'Limousine', l: 4.78, w: 1.84, h: 1.45, wheelR: 0.33, ovF: 0.86, ovR: 1.0, nose: 0.7, cowl: 0.94, belt: 0.97, ws: 1.38, wsRun: 0.82, rear: 'stufe', roofEnd: 1.42, deck: 1.0, sill: 0.16, boxy: 4.6, tumble: 0.17, doors: 4, chrome: true, exhaust: 2 },
  kombi: { label: 'Kombi', l: 4.86, w: 1.84, h: 1.5, wheelR: 0.33, ovF: 0.86, ovR: 1.02, nose: 0.7, cowl: 0.94, belt: 0.98, ws: 1.36, wsRun: 0.8, rear: 'steil', roofEnd: 0.18, deck: 1.02, sill: 0.16, boxy: 4.8, tumble: 0.15, doors: 5, chrome: false, rails: true },
  suv: { label: 'SUV', l: 4.72, w: 1.93, h: 1.72, wheelR: 0.37, ovF: 0.86, ovR: 0.92, nose: 0.86, cowl: 1.1, belt: 1.13, ws: 1.32, wsRun: 0.74, rear: 'steil', roofEnd: 0.2, deck: 1.15, sill: 0.22, boxy: 5.4, tumble: 0.13, doors: 5, chrome: true, rails: true, exhaust: 2 },
  sport: { label: 'Sportwagen', l: 4.5, w: 1.92, h: 1.26, wheelR: 0.34, ovF: 0.92, ovR: 0.82, nose: 0.56, cowl: 0.82, belt: 0.86, ws: 1.62, wsRun: 0.9, rear: 'fliess', roofEnd: 1.05, deck: 0.92, sill: 0.12, boxy: 3.8, tumble: 0.2, doors: 2, chrome: false, exhaust: 4 },
  luxus: { label: 'Oberklasse', l: 5.15, w: 1.95, h: 1.5, wheelR: 0.36, ovF: 0.92, ovR: 1.12, nose: 0.74, cowl: 0.98, belt: 1.0, ws: 1.52, wsRun: 0.86, rear: 'stufe', roofEnd: 1.48, deck: 1.04, sill: 0.17, boxy: 4.9, tumble: 0.16, doors: 4, chrome: true, exhaust: 2 },
  transporter: { label: 'Transporter', l: 5.3, w: 2.0, h: 2.3, wheelR: 0.36, ovF: 0.75, ovR: 1.0, nose: 0.78, cowl: 1.08, belt: 1.12, ws: 0.95, wsRun: 0.62, rear: 'kasten', roofEnd: 0.0, deck: 1.15, sill: 0.2, boxy: 7, tumble: 0.06, doors: 4, chrome: false, panelVan: true },
  kastenwagen: { label: 'Lieferwagen', l: 6.0, w: 2.1, h: 2.65, wheelR: 0.38, ovF: 0.78, ovR: 1.3, nose: 0.82, cowl: 1.16, belt: 1.2, ws: 1.0, wsRun: 0.6, rear: 'kasten', roofEnd: 0.0, deck: 1.2, sill: 0.22, boxy: 8, tumble: 0.05, doors: 4, chrome: false, panelVan: true },
  hochdach: { label: 'Hochdachkombi', l: 4.42, w: 1.82, h: 1.82, wheelR: 0.32, ovF: 0.76, ovR: 0.78, nose: 0.74, cowl: 1.0, belt: 1.05, ws: 1.0, wsRun: 0.72, rear: 'kasten', roofEnd: 0.05, deck: 1.05, sill: 0.17, boxy: 6, tumble: 0.08, doors: 5, chrome: false },
  pickup: { label: 'Pick-up', l: 5.3, w: 1.92, h: 1.8, wheelR: 0.38, ovF: 0.9, ovR: 1.15, nose: 0.92, cowl: 1.14, belt: 1.16, ws: 1.5, wsRun: 0.68, rear: 'pritsche', roofEnd: 2.05, deck: 1.16, sill: 0.25, boxy: 6.5, tumble: 0.1, doors: 4, chrome: true },
};


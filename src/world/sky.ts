import { BackSide, Color, Float32BufferAttribute, Group, Mesh, MeshBasicMaterial, SphereGeometry, type PerspectiveCamera } from 'three';
import type { Rgb, SkyState } from './atmosphere';

/**
 * Himmelskuppel (Außenwelt A6): Farbverlauf Boden → Horizont → Zenit als Vertexfarben (MeshBasicMaterial – wird von
 * Nebel und Umgebungsverdeckung ausgenommen), Sonnen- bzw. Mondscheibe. Folgt der Kamera und liegt knapp innerhalb
 * der Fernebene. Hintergrund- und Nebelfarbe = Horizontfarbe, damit Dunst und Himmel ineinander übergehen.
 */
export class SkyDome {
  readonly root = new Group();
  private readonly geo = new SphereGeometry(1, 32, 16);
  private readonly dome: Mesh;
  private readonly disc: Mesh;
  private readonly discMat = new MeshBasicMaterial({ color: 0xfff6e0, fog: false, toneMapped: false, depthWrite: false });
  private key = '';
  private sunDir = { x: 0, y: 1, z: 0 };

  constructor() {
    this.root.name = 'sky';
    this.root.userData.noBatch = true;
    this.root.renderOrder = -10;
    this.geo.setAttribute('color', new Float32BufferAttribute(new Float32Array(this.geo.attributes.position.count * 3), 3));
    this.dome = new Mesh(this.geo, new MeshBasicMaterial({ vertexColors: true, side: BackSide, fog: false, depthWrite: false }));
    this.dome.renderOrder = -10;
    this.dome.frustumCulled = false;
    this.disc = new Mesh(new SphereGeometry(1, 16, 8), this.discMat);
    this.disc.renderOrder = -9;
    this.disc.frustumCulled = false;
    this.root.add(this.dome, this.disc);
  }

  /** Farben und Sonnenstand übernehmen (nur bei Änderung neu einfärben) */
  set(s: SkyState): void {
    this.sunDir = s.sunDir;
    const key = `${s.top.map((v) => v.toFixed(2))}|${s.horizon.map((v) => v.toFixed(2))}|${s.ground.map((v) => v.toFixed(2))}`;
    const moon = s.elevation <= -3;
    this.discMat.color.setRGB(...(moon ? ([0.75, 0.82, 1] as Rgb) : ([1.6, 1.45, 1.2] as Rgb)));
    this.disc.visible = s.elevation > -2 || moon;
    if (key === this.key) return;
    this.key = key;
    const pos = this.geo.attributes.position;
    const col = this.geo.attributes.color;
    const c = new Color();
    const top = new Color(...s.top);
    const hor = new Color(...s.horizon);
    const gnd = new Color(...s.ground);
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y >= 0) c.copy(hor).lerp(top, Math.pow(y, 0.55));
      else c.copy(hor).lerp(gnd, Math.min(1, -y * 4));
      col.setXYZ(i, c.r, c.g, c.b);
    }
    col.needsUpdate = true;
  }

  /** Vor dem Rendern: Kuppel um die Kamera, knapp innerhalb der Fernebene */
  follow(camera: PerspectiveCamera): void {
    const r = camera.far * 0.9;
    this.root.position.copy(camera.position);
    this.dome.scale.setScalar(r);
    const d = this.sunDir;
    const dr = r * 0.97;
    this.disc.position.set(d.x * dr, d.y * dr, d.z * dr);
    this.disc.scale.setScalar(r * 0.02);
    this.root.updateMatrixWorld(true);
  }
}

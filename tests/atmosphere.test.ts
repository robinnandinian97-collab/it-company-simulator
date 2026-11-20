import { test } from 'node:test';
import assert from 'node:assert/strict';
import { skyAt } from '@/world/atmosphere';

/** Außenwelt A6 – Tageszeit wie in Godot (atmosphere.gd): Sonnenbogen, Licht, Himmel, Nacht. */

test('Sonnenbogen: Aufgang ≈ 6:00 im Osten, Höchststand ≈ 58° gegen 13:15 im Süden, Untergang ≈ 20:30 im Westen', () => {
  assert.ok(Math.abs(skyAt(360).elevation) < 0.01, 'Aufgang 6:00');
  assert.ok(Math.abs(skyAt(1230).elevation) < 0.01, 'Untergang 20:30');
  assert.ok(Math.abs(skyAt(795).elevation - 58) < 0.01, 'Höchststand 13:15');
  const morning = skyAt(8 * 60).sunDir;
  const noon = skyAt(795).sunDir;
  const evening = skyAt(19 * 60).sunDir;
  assert.ok(morning.x > 0.5, 'morgens Osten (+X)');
  assert.ok(evening.x < -0.5, 'abends Westen (−X)');
  assert.ok(noon.z < -0.4 && Math.abs(noon.x) < 0.05, 'mittags Süden (−Z)');
  for (const m of [420, 600, 795, 1000, 1200]) {
    const d = skyAt(m).sunDir;
    assert.ok(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-9 && d.y > 0, `Richtung normiert, über dem Horizont (${m})`);
  }
});

test('Licht: mittags hell und weiß, abends warm, nachts schwaches bläuliches Mondlicht; Nachtstärke für Laternen', () => {
  const noon = skyAt(795);
  const dusk = skyAt(1200);
  const night = skyAt(60);
  assert.ok(noon.sunIntensity > 1.3 && noon.night === 0);
  assert.ok(dusk.sunColor[2] < noon.sunColor[2] - 0.1, 'Abendlicht wärmer (weniger Blau)');
  assert.ok(dusk.horizon[0] > dusk.horizon[2], 'Abendrot am Horizont');
  assert.equal(night.sunIntensity, 0.14);
  assert.ok(night.sunColor[2] > night.sunColor[0], 'Mondlicht bläulich');
  assert.equal(night.night, 1);
  assert.ok(night.exposure > noon.exposure, 'nachts etwas höhere Belichtung');
  assert.ok(night.top[2] < noon.top[2] && night.ambient < noon.ambient);
  // Übergang stetig (keine Sprünge von Minute zu Minute)
  for (let m = 0; m < 1440; m++) {
    const a = skyAt(m);
    const b = skyAt(m + 1);
    assert.ok(Math.abs(a.night - b.night) < 0.05 && Math.abs(a.ambient - b.ambient) < 0.05, `stetig bei ${m}`);
  }
});

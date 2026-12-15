shader_type sky;
// Himmel der Spielwelt (G1, GRAPHICS_UPGRADE.md): Farbverlauf Boden → Horizont → Zenit nach Tageszeit (SkyModel),
// Sonnen- bzw. Mondscheibe mit Hof aus dem gerichteten Licht, prozedurale Wolkendecke (fbm auf einer Ebene).
// Kein TIME: Die Wolken wandern über `cloud_offset` (Spieluhr) – die Umgebungs-Map wird nur bei Änderung neu
// berechnet. In der Würfelkarte für Reflexionen/Umgebungslicht reichen weniger Rauschoktaven.

uniform vec3 top_color : source_color = vec3(0.25, 0.45, 0.75);
uniform vec3 horizon_color : source_color = vec3(0.72, 0.8, 0.89);
uniform vec3 ground_color : source_color = vec3(0.37, 0.36, 0.33);
uniform float sky_energy = 1.0;
uniform float day = 1.0;
uniform float dusk = 0.0;
uniform float cloud_coverage : hint_range(0.0, 1.0) = 0.45;
uniform vec2 cloud_offset = vec2(0.0);
uniform int cloud_octaves : hint_range(0, 6) = 5;
uniform float sun_disc_size = 0.9995;

float hash(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

float noise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	vec2 u = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}

float fbm(vec2 p, int octaves) {
	float v = 0.0;
	float a = 0.5;
	for (int i = 0; i < 6; i++) {
		if (i >= octaves) break;
		v += a * noise(p);
		p = p * 2.03 + vec2(17.1, 9.2);
		a *= 0.5;
	}
	return v;
}

void sky() {
	vec3 dir = normalize(EYEDIR);
	float y = dir.y;
	vec3 col;
	if (y >= 0.0) {
		col = mix(horizon_color, top_color, pow(y, 0.55));
	} else {
		col = mix(horizon_color * 0.85, ground_color, clamp(-y * 4.0, 0.0, 1.0));
	}
	col *= sky_energy;

	// Sonne (bzw. Mond): Scheibe und weicher Hof um die Lichtrichtung
	if (LIGHT0_ENABLED) {
		float d = dot(dir, LIGHT0_DIRECTION);
		vec3 lc = LIGHT0_COLOR * LIGHT0_ENERGY;
		float halo = pow(max(d, 0.0), 180.0) * 0.6 + pow(max(d, 0.0), 12.0) * 0.12 * (0.4 + dusk);
		col += lc * halo * step(-0.05, y);
		float disc = smoothstep(sun_disc_size, sun_disc_size + 0.0003, d);
		col += lc * disc * (day > 0.05 ? 18.0 : 3.5) * step(0.0, y);
	}

	// Wolken: Ebene über dem Betrachter, zum Horizont ausgeblendet
	if (y > 0.0 && cloud_octaves > 0) {
		vec2 uv = dir.xz / (y + 0.08) * 0.9 + cloud_offset;
		int oct = AT_CUBEMAP_PASS ? min(cloud_octaves, 3) : cloud_octaves;
		float n = fbm(uv, oct);
		float c = smoothstep(1.0 - cloud_coverage - 0.1, 1.0 - cloud_coverage + 0.35, n);
		c *= smoothstep(0.0, 0.18, y);
		// Licht auf den Wolken: tagsüber hell mit Sonnenfarbe, Abendrot an der Unterseite, nachts dunkelgrau
		vec3 lit = LIGHT0_ENABLED ? LIGHT0_COLOR * clamp(LIGHT0_ENERGY, 0.0, 1.4) : vec3(0.3);
		vec3 cloud_col = mix(vec3(0.05, 0.06, 0.09), mix(vec3(0.78, 0.8, 0.84), vec3(1.0), day) * (0.55 + 0.45 * lit), day);
		cloud_col = mix(cloud_col, horizon_color * 1.1, dusk * 0.5);
		// dichtere Wolkenmitte etwas dunkler (Volumeneindruck)
		cloud_col *= 1.0 - 0.25 * smoothstep(0.55, 0.95, n) * day;
		col = mix(col, cloud_col * sky_energy, c * 0.92);
	}
	COLOR = col;
}

shader_type spatial;
render_mode cull_disabled;
// Kopf, Haare, Bart, Brille, Kopfbedeckung (G8) – wie CHARACTER_MATERIAL (src/world/characters/build.ts):
// Vertexfarbe (linear), Alpha = Materialklasse (0 Haut, 0,5 Haar, 1 Stoff/Leder) → Struktur und Rauheit.

// Figurenstil „toon“: glatte, flächige Farben (kaum Struktur), weicheres Licht
uniform bool toon = false;

varying vec3 v_obj;

float h_hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float h_noise(vec3 x) {
	vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h_hash(i), h_hash(i + vec3(1,0,0)), f.x), mix(h_hash(i + vec3(0,1,0)), h_hash(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(h_hash(i + vec3(0,0,1)), h_hash(i + vec3(1,0,1)), f.x), mix(h_hash(i + vec3(0,1,1)), h_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void vertex() {
	v_obj = VERTEX;
}

void fragment() {
	float cls = COLOR.a;
	float n = h_noise(v_obj * 70.0) * 0.6 + h_noise(v_obj * 14.0) * 0.4;
	float str = (cls > 0.75 ? 0.16 : (cls > 0.25 ? 0.22 : 0.05)) * (toon ? 0.3 : 1.0);
	ALBEDO = COLOR.rgb * (1.0 - str * 0.5 + n * str);
	ROUGHNESS = cls > 0.75 ? 0.86 : (cls > 0.25 ? 0.55 : 0.5);
	SPECULAR = cls > 0.25 && cls < 0.75 ? 0.45 : 0.4;
	if (toon) {
		ROUGHNESS = cls > 0.75 ? 0.75 : 0.62;
		SPECULAR = 0.3;
	}
}

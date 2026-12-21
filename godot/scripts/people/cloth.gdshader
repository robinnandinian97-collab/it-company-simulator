shader_type spatial;
render_mode cull_disabled;
// Kleidung des Menschenmodells (G8) – Port von clothMaterial (src/world/characters/human.ts):
// Farbe je Körperregion (CUSTOM0.w), feine Webstruktur + weiche Falten, Haut kaum Variation, Gürtel mit Schnalle,
// Faltenschatten über dem Gürtel; Region 7 (Kopf der Puppe) ist verdeckt – den Kopf baut der Kopf-Baukasten.
// Farben je Figur als Instanz-Parameter (linear).

instance uniform vec3 r_skin;
instance uniform vec3 r_top;
instance uniform vec3 r_upper;
instance uniform vec3 r_lower;
instance uniform vec3 r_thigh;
instance uniform vec3 r_shin;
instance uniform vec3 r_shoe;
instance uniform vec3 r_belly;
instance uniform vec3 r_hand;
// Gürtel: x = Höhe (Modellraum), y = an (1)/aus
instance uniform vec2 belt;
instance uniform vec3 belt_color;

// Figurenstil „toon“: flächige Stoffe ohne feine Webstruktur, nur sanfte Falten
uniform bool toon = false;

varying flat float v_region;
varying vec3 v_obj;

float h_hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float h_noise(vec3 x) {
	vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(mix(h_hash(i), h_hash(i + vec3(1,0,0)), f.x), mix(h_hash(i + vec3(0,1,0)), h_hash(i + vec3(1,1,0)), f.x), f.y),
		mix(mix(h_hash(i + vec3(0,0,1)), h_hash(i + vec3(1,0,1)), f.x), mix(h_hash(i + vec3(0,1,1)), h_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

void vertex() {
	v_region = CUSTOM0.w;
	v_obj = CUSTOM0.xyz;
}

void fragment() {
	int rg = int(v_region + 0.5);
	if (rg == 7) discard;
	vec3 rc = r_skin;
	if (rg == 1) rc = r_top;
	else if (rg == 2) rc = r_upper;
	else if (rg == 3) rc = r_lower;
	else if (rg == 4) rc = r_thigh;
	else if (rg == 5) rc = r_shin;
	else if (rg == 6) rc = r_shoe;
	else if (rg == 8) rc = r_belly;
	else if (rg == 9) rc = r_hand;
	bool skin_r = dot(abs(rc - r_skin), vec3(1.0)) < 0.001;
	float n1 = h_noise(v_obj * 90.0);
	float n2 = h_noise(v_obj * vec3(8.0, 22.0, 8.0));
	float tex = skin_r ? 0.97 + 0.03 * n1 : 0.86 + 0.08 * n1 + 0.1 * n2;
	if (toon) {
		tex = skin_r ? 1.0 : 0.95 + 0.06 * n2;
	}
	float by = v_obj.y - belt.x;
	if (belt.y > 0.5 && (rg == 1 || rg == 4 || rg == 8) && abs(by + 0.01) < 0.022) {
		rc = abs(v_obj.x) < 0.03 && v_obj.z > 0.0 ? vec3(0.52, 0.48, 0.34) : belt_color;
		tex = 0.9 + 0.1 * n1;
	} else if ((rg == 1 || rg == 8) && by > 0.012 && by < 0.07) {
		tex *= 0.86 + 0.14 * smoothstep(0.012, 0.07, by);
	}
	ALBEDO = rc * tex;
	ROUGHNESS = skin_r ? 0.52 : (rg == 6 ? 0.45 : 0.86);
	SPECULAR = skin_r ? 0.4 : 0.3;
	if (toon) {
		ROUGHNESS = skin_r ? 0.62 : (rg == 6 ? 0.5 : 0.8);
		SPECULAR = 0.3;
	}
}

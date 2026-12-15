// Fenster mit Raumtiefe (G6, „Fake-Interior“ / Interior Mapping): hinter jeder Scheibe wird ein Raum vorgetäuscht –
// Rückwand, Seitenwände, Boden, Decke, Möbelschatten und Vorhänge, ohne echte Innenraum-Geometrie (kein Draw Call
// mehr als eine flache Scheibe). Der Blickstrahl wird im Fensterraum (U entlang der Fassade, V nach oben, N nach außen)
// mit einem Quader der Tiefe `room_depth` geschnitten. Nachts leuchtet ein Teil der Räume (globales city_night).
//
// Mesh-Daten je Scheibe:  UV = 0..1 über das Fenster (V = 0 unten) · UV2 = Breite, Höhe in Metern
//                          COLOR.r = Zufall je Fenster (Raumfarbe, Möbel) · COLOR.g = Zufall (Licht an/aus)
//                          COLOR.b = Vorhang (0..1) · COLOR.a = Stockwerk-Zufall · TANGENT = U-Richtung (Welt)
// mode 0 = Wohnung/Büro, 1 = Laden (Regale, Theke, hell), 2 = Büro (Großraum, Deckenleuchten)
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

global uniform float city_night;

uniform int mode = 0;
uniform float room_depth = 3.5;
uniform float glass_tint = 0.12;
uniform vec4 frame_light : source_color = vec4(1.0, 0.86, 0.66, 1.0);
uniform vec4 cool_light : source_color = vec4(0.8, 0.88, 1.0, 1.0);
uniform float lit_share = 0.55;
uniform float day_brightness = 0.15;

varying vec3 v_wpos;
varying vec3 v_u;
varying vec3 v_n;
varying vec2 v_size;
varying vec4 v_rand;

float hash11(float p) {
	p = fract(p * 0.1031);
	p *= p + 33.33;
	p *= p + p;
	return fract(p);
}

void vertex() {
	v_wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_u = normalize(mat3(MODEL_MATRIX) * TANGENT);
	v_n = normalize(mat3(MODEL_MATRIX) * NORMAL);
	v_size = UV2;
	v_rand = COLOR;
}

// Farbe einer Raumfläche: face 0 Rückwand, 1 links/rechts, 2 Boden, 3 Decke; p = Punkt im Raum (0..1, 0..1, 0..1)
vec3 room_color(int face, vec3 p, float r1, float r2, float width) {
	vec3 wall = mix(vec3(0.82, 0.78, 0.7), vec3(0.62, 0.7, 0.74), r1);
	wall = mix(wall, vec3(0.78, 0.68, 0.6), step(0.75, r2) * 0.6);
	vec3 floor_c = mix(vec3(0.42, 0.3, 0.2), vec3(0.55, 0.52, 0.48), step(0.5, r2));
	vec3 ceil_c = vec3(0.9, 0.9, 0.88);
	if (mode == 1) {
		wall = mix(vec3(0.92, 0.9, 0.86), vec3(0.85, 0.88, 0.9), r1);
		floor_c = vec3(0.7, 0.68, 0.64);
	} else if (mode == 2) {
		wall = vec3(0.86, 0.87, 0.88);
		floor_c = vec3(0.45, 0.47, 0.5);
	}
	vec3 c = wall;
	if (face == 2) {
		c = floor_c;
		// Dielen / Fliesen
		c *= 0.9 + 0.1 * step(0.5, fract(p.x * (mode == 1 ? 6.0 : 9.0)));
	} else if (face == 3) {
		c = ceil_c;
		if (mode != 0) {
			// Deckenleuchten (Laden, Büro): Rasterstreifen
			float strip = step(0.85, fract(p.z * 3.0 + 0.2)) * step(0.15, p.x) * step(p.x, 0.85);
			c = mix(c, vec3(1.6), strip);
		}
	} else if (face == 0) {
		// Rückwand: Möbel/Regale als dunklere Flächen, Bild an der Wand
		if (mode == 1) {
			// Regaleinheiten à ~1,4 m mit Lücken, Fachböden, Waren in kleinen Gruppen
			float xm = p.x * width;
			float unit = floor(xm / 1.4);
			float ux = fract(xm / 1.4);
			float shelf = step(0.08, p.y) * step(p.y, 0.78) * step(0.06, ux) * step(ux, 0.94) * step(0.25, hash11(unit + r1 * 31.0));
			float board = step(0.82, fract(p.y * 4.5));
			float item = floor(xm / 0.18);
			vec3 goods = mix(vec3(0.72, 0.32, 0.26), vec3(0.26, 0.46, 0.68), hash11(item + unit * 3.0 + r1 * 50.0));
			goods = mix(goods, vec3(0.88, 0.78, 0.34), step(0.66, hash11(item * 1.7 + floor(p.y * 4.5) * 7.0 + r2 * 30.0)));
			goods = mix(goods, vec3(0.92, 0.9, 0.86), step(0.82, hash11(item * 2.3 + floor(p.y * 4.5))));
			float gap = step(0.62, fract(xm / 0.18)) * 0.5;
			vec3 shelf_c = mix(goods * (1.0 - gap), vec3(0.42, 0.36, 0.3), board);
			c = mix(c, shelf_c, shelf);
		} else if (mode == 2) {
			float cab = step(p.y, 0.32) * step(0.05, p.x) * step(p.x, 0.95);
			c = mix(c, vec3(0.55, 0.57, 0.6), cab);
		} else {
			float sofa_x = 0.2 + 0.3 * r2;
			float sofa = step(sofa_x, p.x) * step(p.x, sofa_x + 0.45) * step(p.y, 0.28);
			c = mix(c, mix(vec3(0.3, 0.33, 0.42), vec3(0.5, 0.38, 0.3), r1), sofa);
			float pic = step(0.6 - 0.2 * r1, p.x) * step(p.x, 0.78 - 0.2 * r1) * step(0.5, p.y) * step(p.y, 0.68);
			c = mix(c, mix(vec3(0.3, 0.45, 0.55), vec3(0.7, 0.5, 0.3), r2), pic);
			// Regal an der Rückwand
			float shelf = step(0.05, p.x) * step(p.x, 0.22) * step(p.y, 0.75) * step(0.4, r1);
			c = mix(c, vec3(0.4, 0.3, 0.22), shelf);
		}
	} else {
		// Seitenwände: Türrahmen oder Schrank
		float door = step(0.6, p.z) * step(p.z, 0.85) * step(p.y, 0.75) * step(0.5, r2);
		c = mix(c, c * 0.75, door);
	}
	return c;
}

void fragment() {
	// Blickstrahl im Fensterraum: x entlang U, y nach oben, z nach außen (Raum liegt bei z < 0)
	vec3 up = vec3(0.0, 1.0, 0.0);
	vec3 d = normalize(v_wpos - CAMERA_POSITION_WORLD);
	vec3 rd = vec3(dot(d, v_u) / max(v_size.x, 0.1), dot(d, up) / max(v_size.y, 0.1), dot(d, v_n) / room_depth);
	vec3 ro = vec3(UV.x, UV.y, 0.0);
	// Schnitt mit dem Raumquader [0,1]×[0,1]×[-1,0]
	vec3 inv = 1.0 / (rd + vec3(1e-5));
	vec3 tx = vec3((step(0.0, rd.x) - ro.x) * inv.x, (step(0.0, rd.y) - ro.y) * inv.y, (-1.0 - ro.z) * inv.z);
	float t = min(min(tx.x, tx.y), tx.z);
	vec3 hit = ro + rd * t;
	int face = 0;
	if (t == tx.x) {
		face = 1;
	} else if (t == tx.y) {
		face = rd.y < 0.0 ? 2 : 3;
	}
	vec3 p = vec3(hit.x, hit.y, -hit.z);
	if (face == 2 || face == 3) {
		p = vec3(hit.x, hit.y, -hit.z);
	}
	float r1 = v_rand.r;
	float r2 = fract(v_rand.r * 7.31 + v_rand.a);
	vec3 c = room_color(face, p, r1, r2, v_size.x);
	// Tiefe: hintere Bereiche dunkler (Tageslicht fällt durchs Fenster)
	float depth_shade = mix(1.0, 0.55, clamp(-hit.z, 0.0, 1.0));
	// Vorhänge an den Fensterrändern (auf der Scheibe)
	float curtain = v_rand.b;
	float cm = max(smoothstep(curtain * 0.32, curtain * 0.32 - 0.04, UV.x), smoothstep(1.0 - curtain * 0.32, 1.0 - curtain * 0.32 + 0.04, UV.x));
	cm *= step(0.05, curtain) * (mode == 0 ? 1.0 : 0.0);
	vec3 curtain_c = mix(vec3(0.86, 0.82, 0.74), vec3(0.55, 0.6, 0.66), fract(r1 * 13.0));
	curtain_c *= 0.92 + 0.08 * sin(UV.x * 90.0);
	// Licht: nachts brennt in einem Teil der Räume Licht (Läden/Büros abends meist)
	float share = mode == 1 ? 0.95 : (mode == 2 ? 0.45 : lit_share);
	float lit = step(v_rand.g, share) * city_night;
	vec3 lamp = mix(frame_light.rgb, cool_light.rgb, step(0.75, fract(v_rand.g * 11.0)));
	vec3 inside = c * depth_shade;
	inside = mix(inside, curtain_c, cm);
	// Das Rauminnere wird nicht von der Sonne beschienen: es leuchtet selbst (Tageslicht im Raum bzw. Lampen) –
	// die Scheibe selbst ist dunkel und spiegelt (Glanzlicht/Umgebung)
	float day = 1.0 - city_night;
	ALBEDO = vec3(0.012, 0.015, 0.018) + vec3(glass_tint * 0.02);
	EMISSION = inside * day_brightness * day * (mode == 1 ? 1.15 : 1.0) + inside * lamp * lit * (mode == 1 ? 1.6 : 1.1);
	// Glas: glatt, spiegelt Himmel/Umgebung (Fresnel aus dem Standard-Lichtmodell)
	ROUGHNESS = 0.1;
	METALLIC = 0.0;
	SPECULAR = 0.38;
}

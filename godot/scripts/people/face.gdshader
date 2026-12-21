shader_type spatial;
render_mode blend_mix, depth_draw_never, cull_back, shadows_disabled;
// Gesicht (G8) – Port von drawFace (src/world/characters/face.ts) als Shader statt Canvas-Bild:
// Bartschatten, Wangen, Augenringe, Nasenschatten, Augen (Lederhaut, Iris, Pupille, Glanzpunkt, Lider, Lidstrich,
// Wimpern), Brauen, Mund (offen/fröhlich/wütend/müde/neutral), Sommersprossen, Leberfleck, Grübchen, Narbe, Falten.
// Gezeichnet in den Pixelkoordinaten des Originals (256 × 256, UV der Gesichtsschale), Farben in sRGB wie Canvas.
// Je Figur nur Instanz-Parameter – Mimik, Lidschlag und Mund wechseln ohne neues Material.

instance uniform vec3 f_skin;
instance uniform vec3 f_eye;
instance uniform vec3 f_brow;
// rgb Bartschatten, a = vorhanden
instance uniform vec4 f_stubble;
// x Variante (0–5), y weiblich, z alt, w Ausdruck (0 neutral, 1 fröhlich, 2 wütend, 3 müde, 4 überrascht)
instance uniform vec4 f_params;
// x Lidschlag, y Mund offen
instance uniform vec2 f_state;
// Figurenstil „toon“ (1): Augen sind Augäpfel (eyes.gdshader) – hier nur Brauen, Mund, Wangen, Falten passend dazu
instance uniform float f_toon;

float seg_d(vec2 p, vec2 a, vec2 b) {
	vec2 pa = p - a;
	vec2 ba = b - a;
	float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
	return length(pa - ba * h);
}
// Abstand zur quadratischen Bézierkurve (abgetastet)
float bez_d(vec2 p, vec2 a, vec2 c, vec2 b) {
	float d = 1e9;
	vec2 prev = a;
	for (int i = 1; i <= 10; i++) {
		float t = float(i) / 10.0;
		vec2 q = mix(mix(a, c, t), mix(c, b, t), t);
		d = min(d, seg_d(p, prev, q));
		prev = q;
	}
	return d;
}
// Fläche unter der Bézierkurve bis zur Sehne (geschlossener Pfad wie Canvas closePath)
float bez_fill(vec2 p, vec2 a, vec2 c, vec2 b, float px) {
	// Punkt zwischen Sehne (y der Endpunkte) und Kurve: Kurvenpunkt bei gleichem x
	float t = clamp((p.x - a.x) / max(b.x - a.x, 1e-4), 0.0, 1.0);
	vec2 q = mix(mix(a, c, t), mix(c, b, t), t);
	float chord = mix(a.y, b.y, t);
	float lo = min(chord, q.y);
	float hi = max(chord, q.y);
	float inside = min(p.y - lo, hi - p.y);
	float xin = min(p.x - a.x, b.x - p.x);
	return clamp(0.5 + min(inside, xin) / px, 0.0, 1.0);
}
float ellipse(vec2 p, vec2 c, vec2 r, float px) {
	vec2 q = (p - c) / r;
	float d = (length(q) - 1.0) * min(r.x, r.y);
	return clamp(0.5 - d / px, 0.0, 1.0);
}
float circle(vec2 p, vec2 c, float r, float px) {
	return clamp(0.5 - (length(p - c) - r) / px, 0.0, 1.0);
}
float stroke(float d, float w, float px) {
	return clamp(0.5 - (d - w * 0.5) / px, 0.0, 1.0);
}
float rect(vec2 p, vec2 lo, vec2 hi, float px) {
	vec2 d = min(p - lo, hi - p);
	return clamp(0.5 + min(d.x, d.y) / px, 0.0, 1.0);
}
vec4 over(vec4 dst, vec3 c, float a) {
	float oa = a + dst.a * (1.0 - a);
	vec3 oc = (c * a + dst.rgb * dst.a * (1.0 - a)) / max(oa, 1e-5);
	return vec4(oc, oa);
}
vec3 shade(vec3 c, float f) { return clamp(c * f, 0.0, 1.0); }
float py(float theta) { return (theta - 0.85) / 1.7 * 256.0; }

void fragment() {
	vec2 p = UV * 256.0;
	float px = max(length(fwidth(p)) * 0.75, 0.35);
	int vi = int(f_params.x + 0.5);
	// Varianten: Augengröße, Augenabstand, Brauenstärke, Mundbreite
	vec4 V = vec4(1.0, 1.0, 1.0, 1.0);
	if (vi == 1) V = vec4(0.9, 0.95, 1.35, 1.1);
	else if (vi == 2) V = vec4(1.12, 1.03, 0.8, 0.9);
	else if (vi == 3) V = vec4(0.95, 1.07, 1.15, 1.05);
	else if (vi == 4) V = vec4(1.06, 0.98, 0.95, 0.95);
	else if (vi == 5) V = vec4(0.86, 1.02, 1.25, 1.15);
	bool w = f_params.y > 0.5;
	bool old = f_params.z > 0.5;
	int ex = int(f_params.w + 0.5);
	bool happy = ex == 1;
	bool angry = ex == 2;
	bool tired = ex == 3;
	bool surprised = ex == 4;
	bool blink = f_state.x > 0.5;
	bool mouth_open = f_state.y > 0.5;
	float cx = 128.0;
	float eye_y = py(1.52);
	float gap = 43.0 * V.y;
	float ew = 19.0 * V.x;
	float eh = (w ? 22.0 : 20.0) * V.x;
	bool toon = f_toon > 0.5;
	// Lage der Augäpfel in Bildkoordinaten (HeadBuilder.TOON_EYE_*)
	if (toon) {
		eye_y = py(1.5);
		gap = 52.0;
		ew = 44.0;
		eh = 47.0;
	}
	vec4 col = vec4(0.0);

	// Bartschatten
	if (f_stubble.a > 0.5) {
		float my0 = py(2.05);
		float t = clamp((length(p - vec2(cx, my0 + 10.0)) - 10.0) / 80.0, 0.0, 1.0);
		float a = t < 0.7 ? mix(0.44, 0.22, t / 0.7) : mix(0.22, 0.0, (t - 0.7) / 0.3);
		col = over(col, f_stubble.rgb, a * ellipse(p, vec2(cx, my0 + 22.0), vec2(92.0, 58.0), px));
	}
	// Wangen
	for (int k = 0; k < 2; k++) {
		float s = k == 0 ? -1.0 : 1.0;
		float t = clamp((length(p - vec2(cx + s * 52.0, eye_y + (toon ? 62.0 : 42.0))) - 2.0) / 22.0, 0.0, 1.0);
		col = over(col, vec3(220.0, 110.0, 100.0) / 255.0, (happy ? 0.32 : angry ? 0.3 : 0.16) * (1.0 - t));
	}
	// Augenringe
	if (tired && !toon) {
		for (int k = 0; k < 2; k++) {
			float s = k == 0 ? -1.0 : 1.0;
			col = over(col, vec3(90.0, 60.0, 90.0) / 255.0, 0.22 * ellipse(p, vec2(cx + s * gap, eye_y + eh * 0.95), vec2(ew * 0.95, 6.0), px));
		}
	}
	// Nasenschatten
	col = over(col, shade(f_skin, 0.72), 0.45 * ellipse(p, vec2(cx, py(toon ? 1.98 : 1.82)), vec2(10.0, 4.0), px));

	// Augen
	for (int k = 0; k < (toon ? 0 : 2); k++) {
		float s = k == 0 ? -1.0 : 1.0;
		float x = cx + s * gap;
		float ww = surprised ? ew * 1.12 : ew;
		float h = surprised ? eh * 1.2 : happy ? eh * 0.82 : angry ? eh * 0.8 : eh;
		if (blink) {
			col = over(col, vec3(42.0, 28.0, 22.0) / 255.0, stroke(bez_d(p, vec2(x - ww, eye_y + 2.0), vec2(x, eye_y + 8.0), vec2(x + ww, eye_y + 2.0)), 3.2, px));
			continue;
		}
		col = over(col, vec3(251.0, 251.0, 250.0) / 255.0, ellipse(p, vec2(x, eye_y), vec2(ww, h), px));
		float ir = (surprised ? 0.62 : 0.74) * min(ww, h);
		vec2 ic = vec2(x - s * 1.2, eye_y + (tired ? 3.0 : 1.0));
		float gt = clamp((length(p - (ic + vec2(0.0, -2.0))) - 1.0) / max(ir - 1.0, 1.0), 0.0, 1.0);
		col = over(col, mix(shade(f_eye, 1.5), shade(f_eye, 0.75), gt), circle(p, ic, ir, px));
		col = over(col, vec3(18.0, 12.0, 10.0) / 255.0, circle(p, ic, ir * (surprised ? 0.38 : 0.5), px));
		col = over(col, vec3(1.0), 0.95 * circle(p, ic + vec2(-ir * 0.35, -ir * 0.4), ir * 0.24, px));
		// Lider
		if (tired) {
			col = over(col, f_skin, rect(p, vec2(x - ww - 2.0, eye_y - h - 2.0), vec2(x + ww + 2.0, eye_y - h - 2.0 + h * 0.95), px));
		} else if (angry) {
			// Viereck: oben gerade, unten schräg (innen tiefer)
			float yl = eye_y - h * (s > 0.0 ? 0.55 : 0.15);
			float yr = eye_y - h * (s > 0.0 ? 0.15 : 0.55);
			float t = clamp((p.x - (x - ww - 2.0)) / (2.0 * ww + 4.0), 0.0, 1.0);
			float ybot = mix(yl, yr, t);
			float inside = min(min(p.y - (eye_y - h - 2.0), ybot - p.y), min(p.x - (x - ww - 2.0), (x + ww + 2.0) - p.x));
			col = over(col, f_skin, clamp(0.5 + inside / px, 0.0, 1.0));
		}
		if (happy) {
			col = over(col, f_skin, ellipse(p, vec2(x, eye_y + h * 1.15), vec2(ww * 1.3, h * 0.65), px));
		}
		// Lidstrich
		float top = tired ? eye_y - h * 0.05 : eye_y - h;
		float ly = tired ? top : eye_y - h * 0.25;
		col = over(col, vec3(36.0, 23.0, 15.0) / 255.0, stroke(bez_d(p, vec2(x - ww * 1.02, ly), vec2(x, tired ? top - 2.0 : top - 3.0), vec2(x + ww * 1.02, ly)), w ? 3.6 : 2.4, px));
		if (w) {
			col = over(col, vec3(36.0, 23.0, 15.0) / 255.0, stroke(seg_d(p, vec2(x + s * ww * 0.95, eye_y - h * 0.35), vec2(x + s * (ww + 5.0), eye_y - h * 0.6)), 2.0, px));
		}
	}

	// Brauen
	for (int k = 0; k < 2; k++) {
		float s = k == 0 ? -1.0 : 1.0;
		float x = cx + s * gap;
		float by = eye_y - eh - (surprised ? 16.0 : happy ? 11.0 : 8.0);
		float inner = angry ? by + 9.0 : tired ? by - 2.0 : surprised ? by - 3.0 : by;
		float outer = angry ? by - 3.0 : tired ? by + 6.0 : by + 1.0;
		float bw = toon ? 0.72 : 1.0;
		float d = bez_d(p, vec2(x - s * ew * 0.95 * bw, inner), vec2(x, min(inner, outer) - 4.0), vec2(x + s * ew * 1.15 * bw, outer));
		col = over(col, f_brow, stroke(d, (w ? 4.5 : 6.5) * V.z * (toon ? 1.5 : 1.0), px));
	}

	// Mund
	float my = py(toon ? 2.12 : 2.02);
	float mw = (toon ? 17.0 : 21.0) * V.w;
	vec3 lip = w ? vec3(184.0, 82.0, 90.0) / 255.0 : shade(f_skin, 0.55);
	if (mouth_open || surprised) {
		float h = surprised ? 15.0 : happy ? 12.0 : 9.0;
		float ww = surprised ? mw * 0.55 : mw * 0.8;
		vec2 mc = vec2(cx, my + 3.0);
		col = over(col, vec3(74.0, 30.0, 30.0) / 255.0, ellipse(p, mc, vec2(ww, h), px));
		col = over(col, vec3(196.0, 90.0, 90.0) / 255.0, ellipse(p, vec2(cx, my + 3.0 + h * 0.55), vec2(ww * 0.6, h * 0.35), px) * ellipse(p, mc, vec2(ww, h), px));
		if (!surprised) {
			col = over(col, vec3(244.0, 241.0, 234.0) / 255.0, rect(p, vec2(cx - ww * 0.7, my + 3.0 - h + 1.0), vec2(cx + ww * 0.7, my + 3.0 - h + 1.0 + h * 0.35), px) * ellipse(p, mc, vec2(ww, h), px));
		}
		float de = abs(length((p - mc) / vec2(ww, h)) - 1.0) * min(ww, h);
		col = over(col, lip, stroke(de, 2.5, px));
	} else if (happy) {
		vec2 a = vec2(cx - mw * 1.05, my - 3.0);
		vec2 b = vec2(cx + mw * 1.05, my - 3.0);
		vec2 c = vec2(cx, my + 24.0);
		col = over(col, vec3(74.0, 30.0, 30.0) / 255.0, bez_fill(p, a, c, b, px));
		col = over(col, vec3(244.0, 241.0, 234.0) / 255.0, bez_fill(p, vec2(cx - mw * 0.95, my - 2.0), vec2(cx, my + 4.0), vec2(cx + mw * 0.95, my - 2.0), px));
		col = over(col, lip, stroke(bez_d(p, a, c, b), 2.5, px));
	} else if (angry) {
		col = over(col, lip, stroke(bez_d(p, vec2(cx - mw * 0.85, my + 7.0), vec2(cx, my - 6.0), vec2(cx + mw * 0.85, my + 7.0)), 4.0, px));
	} else if (tired) {
		col = over(col, lip, stroke(bez_d(p, vec2(cx - mw * 0.6, my + 3.0), vec2(cx, my + 1.0), vec2(cx + mw * 0.6, my + 4.0)), 3.5, px));
	} else {
		col = over(col, lip, stroke(bez_d(p, vec2(cx - mw * 0.8, my), vec2(cx, my + 7.0), vec2(cx + mw * 0.8, my)), w ? 5.0 : 3.8, px));
	}

	// Besonderheiten
	if (vi == 2) {
		float fa = 0.0;
		for (int i = 0; i < 18; i++) {
			float a = mod(float(i) * 2.399, 6.2831853);
			float r = 6.0 + float((i * 7) % 16);
			for (int k = 0; k < 2; k++) {
				float s = k == 0 ? -1.0 : 1.0;
				fa = max(fa, circle(p, vec2(cx + s * (40.0 + cos(a) * r), eye_y + 34.0 + sin(a) * r * 0.5), 1.6, px));
			}
		}
		col = over(col, shade(f_skin, 0.7), fa);
	} else if (vi == 3) {
		col = over(col, shade(f_skin, 0.45), circle(p, vec2(cx + 34.0, my - 8.0), 2.6, px));
	} else if (vi == 4 && happy) {
		for (int k = 0; k < 2; k++) {
			float s = k == 0 ? -1.0 : 1.0;
			vec2 c = vec2(cx + s * (mw + 12.0), my + 2.0);
			float d = p.y >= c.y ? abs(length(p - c) - 4.0) : min(length(p - c - vec2(4.0, 0.0)), length(p - c + vec2(4.0, 0.0)));
			col = over(col, shade(f_skin, 0.65), stroke(d, 2.0, px));
		}
	} else if (vi == 5) {
		col = over(col, shade(f_skin, 0.78), stroke(seg_d(p, vec2(cx + gap + 10.0, eye_y - eh - 18.0), vec2(cx + gap + 4.0, eye_y - eh - 4.0)), 2.2, px));
	}
	// Falten
	if (old) {
		vec3 wc = shade(f_skin, 0.72);
		float fa = 0.0;
		for (int k = 0; k < 2; k++) {
			float s = k == 0 ? -1.0 : 1.0;
			for (int i = 0; i < 2; i++) {
				fa = max(fa, stroke(seg_d(p, vec2(cx + s * (gap + ew + 3.0), eye_y - 4.0 + float(i) * 6.0), vec2(cx + s * (gap + ew + 11.0), eye_y - 7.0 + float(i) * 9.0)), 1.8, px));
			}
			fa = max(fa, stroke(bez_d(p, vec2(cx + s * 22.0, py(1.86)), vec2(cx + s * 34.0, my - 4.0), vec2(cx + s * 30.0, my + 10.0)), 1.8, px));
		}
		fa = max(fa, stroke(bez_d(p, vec2(cx - 30.0, 22.0), vec2(cx, 16.0), vec2(cx + 30.0, 22.0)), 1.8, px));
		col = over(col, wc, fa);
	}
	if (col.a < 0.01) discard;
	ALBEDO = pow(col.rgb, vec3(2.2));
	ALPHA = col.a;
	ROUGHNESS = 0.55;
	SPECULAR = 0.35;
}

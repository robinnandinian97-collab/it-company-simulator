shader_type spatial;
render_mode cull_back, shadows_disabled;
// Cartoon-Augen (Figurenstil „toon“): zwei Augäpfel als ein Mesh (ein Zeichenaufruf je Figur).
// Iris, Pupille, Lider und Lidstrich werden aus der Normalen des Augapfels berechnet – Lidschlag, Mimik und
// Blickrichtung wechseln nur über Instanz-Parameter, ohne Texturen. Blickrichtung des Meshes: −Z.

// Lidfarbe (Haut, linear)
instance uniform vec3 e_skin;
// Irisfarbe (linear)
instance uniform vec3 e_iris;
// x Lidschlag, y Ausdruck (0 neutral, 1 fröhlich, 2 wütend, 3 müde, 4 überrascht), z/w Blick (seitlich, hoch)
instance uniform vec4 e_state;
// x weiblich (kräftiger Lidstrich), y Irisgröße (Variante)
instance uniform vec2 e_misc;

varying vec3 v_n;
varying float v_side;

void vertex() {
	v_n = NORMAL;
	v_side = VERTEX.x < 0.0 ? -1.0 : 1.0;
}

float aa(float d, float w) {
	return clamp(0.5 - d / max(w, 1e-4), 0.0, 1.0);
}

void fragment() {
	vec3 n = normalize(v_n);
	int ex = int(e_state.y + 0.5);
	bool blink = e_state.x > 0.5;
	float w = fwidth(n.y) * 1.2 + 0.004;
	// Blick: leicht nach innen (schielt nicht), dazu die Blickrichtung der Figur
	vec3 g = normalize(vec3(e_state.z * 0.45 - v_side * 0.04, e_state.w * 0.35 - 0.04, -1.0));
	float ang = acos(clamp(dot(n, g), -1.0, 1.0));
	float iris_r = 0.36 * e_misc.y * (ex == 4 ? 0.82 : 1.0);
	float pupil_r = iris_r * (ex == 4 ? 0.42 : 0.55);
	// Lederhaut leicht warm, zum Rand hin etwas dunkler (Kugelwirkung)
	vec3 col = mix(vec3(0.93, 0.91, 0.86), vec3(0.72, 0.69, 0.66), smoothstep(0.55, 1.35, acos(clamp(-n.z, -1.0, 1.0))));
	float ia = aa(ang - iris_r, w * 2.0);
	vec3 iris = mix(e_iris * 1.25, e_iris * 0.55, smoothstep(0.0, iris_r, ang));
	col = mix(col, iris, ia);
	col = mix(col, vec3(0.03, 0.025, 0.02), aa(ang - pupil_r, w * 2.0));
	// Ring um die Iris
	col = mix(col, e_iris * 0.35, ia * smoothstep(iris_r - 0.06, iris_r, ang));
	float rough = 0.12;
	// Lider: Oberlid deckt alles oberhalb der Kante ab (Kante je Ausdruck), Unterlid beim Lächeln
	float inner = n.x * v_side;   // < 0: zur Nase hin
	float edge = 0.62;
	if (ex == 1) edge = 0.7;
	else if (ex == 2) edge = 0.22 + 0.55 * inner;
	else if (ex == 3) edge = 0.08;
	else if (ex == 4) edge = 1.2;
	if (blink) edge = -1.2;
	float lower = ex == 1 ? -0.42 : -1.5;
	float lid_top = aa(edge - n.y, w);
	float lid_bot = aa(n.y - lower, w);
	float lid = max(lid_top, lid_bot);
	vec3 skin = e_skin * 0.9;
	col = mix(col, skin, lid);
	// Lidstrich an der Kante
	float lw = e_misc.x > 0.5 ? 0.075 : 0.045;
	float line = max(aa(abs(n.y - edge) - lw, w), ex == 1 ? aa(abs(n.y - lower) - lw * 0.7, w) : 0.0);
	if (n.z < 0.35) {
		col = mix(col, vec3(0.09, 0.055, 0.04), line);
	}
	rough = mix(rough, 0.55, lid);
	// Umriss: dunkler Rand im Profil (Cartoon-Kontur)
	float rim = 1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0);
	col = mix(col, col * 0.35, smoothstep(0.72, 0.9, rim));
	ALBEDO = col;
	ROUGHNESS = rough;
	SPECULAR = mix(0.7, 0.35, lid);
}

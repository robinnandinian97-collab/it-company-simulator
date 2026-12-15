// Wildpflanzen, Blumen und Bodendecker im Rasen (G6a): wie das Gras ein mitwanderndes Raster, aber locker und in
// Gruppen (Rauschen). Je Platz aus der Weltposition gewählt:
//   unter Bäumen (Schattenmaske)  → Bodendecker (Efeu, liegende Karte) oder Farn
//   sonst                         → Wildkräuter, Gänseblümchen, gelbe Blüten, vereinzelt Rot/Lavendel
// Das Mesh hat zwei senkrechte gekreuzte Karten (COLOR.r = 0) und eine liegende Karte (COLOR.r = 1).
shader_type spatial;
render_mode cull_disabled, depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

global uniform vec3 veg_view_pos;
global uniform vec4 veg_wind;

uniform sampler2D atlas : source_color, filter_linear_mipmap_anisotropic, repeat_disable;
uniform sampler2D grass_mask : filter_linear_mipmap, repeat_disable;
uniform sampler2D shade_mask : filter_linear_mipmap, repeat_disable;
uniform vec4 mask_rect;
uniform float radius = 30.0;
uniform float spacing = 1.4;
uniform float density = 0.36;
uniform vec4 tint : source_color = vec4(1.0);
// Atlaszellen (Spalte, Zeile) – 4 × 3 Zellen
uniform vec2 atlas_cells = vec2(4.0, 3.0);

varying vec2 v_uv;
varying float v_ao;

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

float vnoise(vec2 p) {
	vec2 i = floor(p);
	vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
}

vec2 cell_uv(float idx, vec2 uv) {
	vec2 c = vec2(mod(idx, atlas_cells.x), floor(idx / atlas_cells.x));
	vec2 inset = vec2(0.006);
	return (c + inset + uv * (1.0 - 2.0 * inset)) / atlas_cells;
}

void vertex() {
	vec3 origin = MODEL_MATRIX[3].xyz;
	vec2 cell = floor(origin.xz / spacing + 0.5);
	float h1 = hash12(cell + 3.1);
	float h2 = hash12(cell + 27.9);
	float h3 = hash12(cell + 55.5);
	float h4 = hash12(cell + 91.7);
	vec2 jit = (vec2(h1, h2) - 0.5) * spacing * 0.9;
	vec2 wp = origin.xz + jit;
	vec2 muv = (wp - mask_rect.xy) * mask_rect.zw;
	float dens = textureLod(grass_mask, muv, 0.0).r;
	// außerhalb der Stadtmaske (z. B. Kundengebäude bei z = −900, G9e) kein Bewuchs
	if (muv.x < 0.0 || muv.x > 1.0 || muv.y < 0.0 || muv.y > 1.0) dens = 0.0;
	float soft = textureLod(grass_mask, muv, 2.0).r;
	float shade = textureLod(shade_mask, muv, 1.0).r;
	float d = distance(wp, veg_view_pos.xz);
	float fade = 1.0 - smoothstep(radius * 0.6, radius, d);
	float clump = vnoise(wp * 0.21 + 3.0);
	bool under_tree = shade > 0.35;
	// Gruppen: Platz nur belegt, wenn das Rauschen an dieser Stelle hoch genug ist
	float present = step(1.0 - density * (under_tree ? 1.3 : 1.0), clump * 0.75 + h3 * 0.35) * step(0.5, dens) * step(0.25, soft);
	float kind;
	bool lying;
	if (under_tree) {
		lying = h4 < 0.7;
		kind = lying ? 7.0 : 9.0;   // Efeu / Farn
	} else {
		float k = fract(h4 * 7.13 + clump * 0.5);
		kind = k < 0.4 ? 11.0 : (k < 0.65 ? 4.0 : (k < 0.85 ? 10.0 : (k < 0.95 ? 5.0 : 6.0)));
		lying = false;
	}
	bool is_lying_card = COLOR.r > 0.5;
	float s = fade * present * (0.65 + 0.55 * h1) * (lying ? 1.25 : 1.0);
	if (is_lying_card != lying) {
		s = 0.0;
	}
	float ang = h2 * 6.2831853;
	mat2 rot = mat2(vec2(cos(ang), sin(ang)), vec2(-sin(ang), cos(ang)));
	vec3 v = VERTEX;
	v.xz = rot * v.xz;
	v *= s;
	float t = TIME;
	float hf = clamp(VERTEX.y / 0.45, 0.0, 1.0);
	vec2 wdir = veg_wind.xy;
	float wave = sin(t * 1.7 - dot(wp, wdir) * 0.33) * 0.5 + 0.5;
	v.xz += wdir * (wave * 0.7 + 0.2 * sin(t * 5.0 + h3 * 6.28)) * 0.07 * veg_wind.z * hf * hf * s;
	if (s < 0.03) {
		v = vec3(0.0);
	}
	VERTEX = v + vec3(jit.x, 0.0, jit.y);
	vec3 n = NORMAL;
	n.xz = rot * n.xz;
	NORMAL = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.6));
	v_uv = cell_uv(kind, UV);
	v_ao = (lying ? 0.85 : mix(0.55, 1.0, hf)) * (1.0 - shade * 0.3);
}

void fragment() {
	vec4 tex = texture(atlas, v_uv);
	vec2 dx = dFdx(v_uv * vec2(2048.0, 1536.0));
	vec2 dy = dFdy(v_uv * vec2(2048.0, 1536.0));
	float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
	ALPHA = clamp(tex.a * (1.0 + mip * 0.3), 0.0, 1.0);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
	if (!FRONT_FACING) {
		NORMAL = -NORMAL;
	}
	ALBEDO = tex.rgb * tint.rgb;
	AO = v_ao;
	AO_LIGHT_AFFECT = 0.3;
	ROUGHNESS = 0.8;
	SPECULAR = 0.3;
	BACKLIGHT = tex.rgb * 0.4;
}

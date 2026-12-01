// Grashalme (G6a): ein MultiMesh aus Halmbüscheln im festen Raster um die Kamera (wandert in Rasterschritten mit,
// die Büschel bleiben daher an ihrem Weltort stehen). Je Büschel aus der Weltposition: Versatz, Drehung, Höhe,
// Farbe. Die Rasenmaske (Bild der Stadt, 0,5 m je Pixel) blendet Halme auf Straßen, Gehwegen, Gebäuden aus; an
// Rändern werden die Halme kürzer (natürlicher Übergang), unter Bäumen dunkler. Wind als Wellen über die Fläche.
shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

global uniform vec3 veg_view_pos;
global uniform vec4 veg_wind;

uniform sampler2D grass_mask : filter_linear_mipmap, repeat_disable;
uniform sampler2D shade_mask : filter_linear_mipmap, repeat_disable;
uniform vec4 mask_rect;
uniform float radius = 30.0;
uniform float spacing = 0.45;
uniform float height = 0.75;
uniform vec4 col_root : source_color = vec4(0.10, 0.16, 0.05, 1.0);
uniform vec4 col_tip : source_color = vec4(0.42, 0.55, 0.19, 1.0);
uniform vec4 col_dry : source_color = vec4(0.60, 0.58, 0.30, 1.0);

varying vec3 v_col;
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
	float a = hash12(i);
	float b = hash12(i + vec2(1.0, 0.0));
	float c = hash12(i + vec2(0.0, 1.0));
	float d = hash12(i + vec2(1.0, 1.0));
	return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void vertex() {
	vec3 origin = MODEL_MATRIX[3].xyz;
	vec2 cell = floor(origin.xz / spacing + 0.5);
	float h1 = hash12(cell);
	float h2 = hash12(cell + 19.7);
	float h3 = hash12(cell + 41.3);
	float h4 = hash12(cell + 73.1);
	vec2 jit = (vec2(h1, h2) - 0.5) * spacing * 0.95;
	vec2 wp = origin.xz + jit;
	vec2 muv = (wp - mask_rect.xy) * mask_rect.zw;
	float dens = textureLod(grass_mask, muv, 0.0).r;
	// außerhalb der Stadtmaske (z. B. Kundengebäude bei z = −900, G9e) kein Bewuchs
	if (muv.x < 0.0 || muv.x > 1.0 || muv.y < 0.0 || muv.y > 1.0) dens = 0.0;
	float soft = textureLod(grass_mask, muv, 2.0).r;
	float shade = textureLod(shade_mask, muv, 1.0).r;
	float d = distance(wp, veg_view_pos.xz);
	float fade = 1.0 - smoothstep(radius * 0.55, radius, d);
	float patch_n = vnoise(wp * 0.13);
	float dry = smoothstep(0.55, 0.85, vnoise(wp * 0.045 + 7.0));
	float s = fade * step(0.5, dens) * (0.45 + 0.55 * smoothstep(0.3, 0.9, soft)) * (0.7 + 0.6 * h3) * (0.7 + 0.6 * patch_n);
	s *= mix(1.0, 0.75, shade);
	float ang = h4 * 6.2831853;
	mat2 rot = mat2(vec2(cos(ang), sin(ang)), vec2(-sin(ang), cos(ang)));
	vec3 v = VERTEX;
	v.xz = rot * v.xz;
	float hf = COLOR.r;
	v.y *= height * s;
	v.xz *= mix(0.6, 1.0, s);
	// Wind: Wellen über die Fläche + Flattern je Halm
	float t = TIME;
	vec2 wdir = veg_wind.xy;
	float wave = sin(t * 1.7 - dot(wp, wdir) * 0.33) * 0.5 + 0.5;
	float flick = sin(t * 4.3 + COLOR.b * 6.28 + h1 * 6.28) * 0.3;
	vec2 bend = wdir * (wave * 0.8 + flick + 0.15) * 0.12 * veg_wind.z * hf * hf * s;
	v.xz += bend;
	v.y -= dot(bend, bend) * 1.6;
	if (s < 0.04) {
		v = vec3(0.0);
	}
	VERTEX = v + vec3(jit.x, 0.0, jit.y);
	vec3 n = NORMAL;
	n.xz = rot * n.xz;
	NORMAL = normalize(mix(n, vec3(0.0, 1.0, 0.0), 0.55));
	vec3 tipc = mix(col_tip.rgb, col_dry.rgb, dry * 0.75) * (0.8 + 0.4 * COLOR.g);
	v_col = mix(col_root.rgb, tipc, smoothstep(0.0, 0.85, hf));
	v_ao = mix(0.5, 1.0, hf) * (1.0 - shade * 0.35);
}

void fragment() {
	if (!FRONT_FACING) {
		NORMAL = -NORMAL;
	}
	ALBEDO = v_col;
	AO = v_ao;
	AO_LIGHT_AFFECT = 0.3;
	ROUGHNESS = 0.85;
	SPECULAR = 0.25;
	BACKLIGHT = v_col * 0.4;
}

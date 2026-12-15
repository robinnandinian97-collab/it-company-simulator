// Laub (G6a): Blattkarten der Bäume, Sträucher, Hecken und Beete.
// - Alpha-Scissor (kein Sortieren, schreibt Tiefe, wirft gefilterte Schatten)
// - Mip-Ausgleich: Deckung bleibt in der Ferne erhalten (sonst „verdunsten“ Kronen in den Mipmaps)
// - kugelförmige Normalen aus dem Mesh (weiche Krone), Rückseiten werden NICHT umgedreht
// - Transluzenz (Gegenlicht), Umgebungsverdeckung aus der Vertexfarbe (innen dunkler)
// - Wind: Schwanken (Gewicht = Vertexfarbe G, zum Rand hin stärker) und Blattflattern, Böen über die Welt
// - Variation je Objekt: instance uniform `variation` (Einzelobjekte) oder INSTANCE_CUSTOM (MultiMesh)
// - Entfernung: Instanzen außerhalb [min_dist, max_dist] fallen weg (MultiMesh-LOD), nahe max_dist schrumpfen sie
shader_type spatial;
render_mode cull_disabled, depth_draw_opaque, diffuse_burley, specular_schlick_ggx;

global uniform vec3 veg_view_pos;
global uniform vec4 veg_wind;

uniform sampler2D atlas : source_color, filter_linear_mipmap_anisotropic, repeat_disable;
uniform vec2 atlas_px = vec2(2048.0, 1536.0);
uniform vec4 tint : source_color = vec4(1.0);
uniform float alpha_cut = 0.5;
uniform float translucency = 0.5;
uniform float roughness_value = 0.8;
uniform float ao_strength = 1.0;
uniform bool use_instance_custom = false;
uniform float sway = 0.08;
uniform float flutter = 0.02;
uniform float min_dist = 0.0;
uniform float max_dist = 100000.0;
uniform float shrink_band = 0.0;

instance uniform vec4 variation = vec4(1.0, 1.0, 1.0, 0.0);

varying vec3 v_tint;
varying float v_ao;

void vertex() {
	vec3 origin = MODEL_MATRIX[3].xyz;
	vec4 vr = variation;
	if (use_instance_custom) {
		vr = INSTANCE_CUSTOM;
	}
	v_tint = vr.rgb;
	v_ao = COLOR.r;
	float d = distance(veg_view_pos.xz, origin.xz);
	float keep = step(min_dist, d) * step(d, max_dist);
	if (shrink_band > 0.0) {
		keep *= 1.0 - smoothstep(max_dist - shrink_band, max_dist, d);
	}
	float w = COLOR.g;
	float phase = COLOR.b * 6.2831853 + vr.a * 6.2831853 + dot(origin.xz, vec2(0.071, 0.053));
	float t = TIME * (0.7 + 0.3 * veg_wind.z);
	vec2 wdir = veg_wind.xy;
	float gust = 0.55 + 0.45 * sin(t * 0.31 + origin.x * 0.013 + origin.z * 0.011);
	float main_wave = sin(t * 1.1 + phase * 0.25) * 0.6 + sin(t * 2.3 + phase * 0.5) * 0.25;
	vec3 disp = vec3(wdir.x, 0.0, wdir.y) * (main_wave * 0.6 + 0.4) * sway * w * w * gust;
	disp += vec3(sin(t * 6.3 + phase * 3.0), sin(t * 7.7 + phase * 2.0) * 0.6, cos(t * 5.9 + phase * 2.7)) * flutter * w;
	disp *= veg_wind.z;
	VERTEX += inverse(mat3(MODEL_MATRIX)) * disp;
	VERTEX *= keep;
}

void fragment() {
	vec4 tex = texture(atlas, UV);
	vec2 dx = dFdx(UV * atlas_px);
	vec2 dy = dFdy(UV * atlas_px);
	float mip = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
	ALPHA = clamp(tex.a * (1.0 + mip * 0.3), 0.0, 1.0);
	ALPHA_SCISSOR_THRESHOLD = alpha_cut;
	if (!FRONT_FACING) {
		NORMAL = -NORMAL;
	}
	float ao = mix(1.0, v_ao, ao_strength);
	vec3 col = tex.rgb * tint.rgb * v_tint;
	ALBEDO = col * mix(1.0, ao, 0.55);
	AO = ao;
	AO_LIGHT_AFFECT = 0.35;
	ROUGHNESS = roughness_value;
	SPECULAR = 0.35;
	BACKLIGHT = col * translucency * ao;
}

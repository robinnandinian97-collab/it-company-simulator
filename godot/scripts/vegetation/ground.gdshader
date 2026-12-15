// Rasenboden (G6a), ersetzt das einfache Rasenmaterial der Bodenfläche:
// - Fototextur (sparse_grass, farbneutral) × Grüntönung, zwei gegeneinander gedrehte Projektionen gegen Kachelmuster
// - großflächige Farbvariation: sattere und trockenere Bereiche statt einheitlichem Grün
// - Übergang zu Gehwegen/Straßen: schmaler, ausgetretener Erdrand (aus der Rasenmaske, Mipmap = weicher Rand)
// - unter Bäumen und Sträuchern dunkler mit etwas Laubstreu (Schattenmaske)
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

uniform sampler2D grass_albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D grass_normal : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D grass_rough : hint_roughness_r, filter_linear_mipmap, repeat_enable;
uniform sampler2D soil_albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D noise_tex : filter_linear_mipmap, repeat_enable;
uniform sampler2D grass_mask : filter_linear_mipmap, repeat_disable;
uniform sampler2D shade_mask : filter_linear_mipmap, repeat_disable;
uniform vec4 mask_rect;
uniform vec4 tint : source_color = vec4(0.37, 0.49, 0.24, 1.0);
uniform vec4 lush_tint : source_color = vec4(0.30, 0.47, 0.18, 1.0);
uniform vec4 dry_tint : source_color = vec4(0.55, 0.53, 0.30, 1.0);
uniform vec4 soil_tint : source_color = vec4(0.55, 0.45, 0.35, 1.0);
uniform vec4 litter_tint : source_color = vec4(0.42, 0.34, 0.20, 1.0);
uniform float scale = 2.5;
uniform float normal_strength = 1.0;

varying vec3 v_wpos;

void vertex() {
	v_wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	TANGENT = vec3(1.0, 0.0, 0.0);
	BINORMAL = vec3(0.0, 0.0, 1.0);
}

void fragment() {
	vec2 p = v_wpos.xz;
	vec2 uv1 = p / scale;
	float ca = cos(0.65);
	float sa = sin(0.65);
	vec2 uv2 = mat2(vec2(ca, sa), vec2(-sa, ca)) * p / (scale * 1.37) + 0.29;
	float n_small = texture(noise_tex, p / 9.0).r;
	float n_mid = texture(noise_tex, p / 41.0 + 0.31).r;
	float n_big = texture(noise_tex, p / 113.0 + 0.67).r;
	float pick = smoothstep(0.4, 0.6, n_small);
	vec3 g1 = texture(grass_albedo, uv1).rgb;
	vec3 g2 = texture(grass_albedo, uv2).rgb;
	vec3 g = mix(g1, g2, pick);
	// Grüntöne: satt ↔ normal ↔ trocken, dazu feine Helligkeit
	vec3 base_tint = mix(lush_tint.rgb, tint.rgb, smoothstep(0.3, 0.6, n_mid));
	base_tint = mix(base_tint, dry_tint.rgb, smoothstep(0.6, 0.85, n_big) * 0.55);
	vec3 col = g * base_tint * (0.85 + 0.3 * n_mid);
	// Ränder zu befestigten Flächen
	vec2 muv = (p - mask_rect.xy) * mask_rect.zw;
	float lawn = textureLod(grass_mask, muv, 1.3).r;
	float shade = texture(shade_mask, muv).r;
	float worn = (1.0 - smoothstep(0.55, 0.9, lawn)) * (0.45 + 0.55 * n_small);
	vec3 soil = texture(soil_albedo, p / 1.7).rgb * soil_tint.rgb;
	col = mix(col, soil, clamp(worn * 0.65, 0.0, 1.0));
	col = mix(col, col * litter_tint.rgb * 2.0, shade * 0.45);
	col *= 1.0 - shade * 0.18;
	ALBEDO = col;
	NORMAL_MAP = mix(texture(grass_normal, uv1).rgb, texture(grass_normal, uv2).rgb, pick);
	NORMAL_MAP_DEPTH = normal_strength;
	ROUGHNESS = mix(texture(grass_rough, uv1).r, 0.95, worn);
	AO = 1.0 - shade * 0.3;
	SPECULAR = 0.3;
}

// Rinde (G6a): Stämme und Äste der Bäume. UV aus dem Baumgenerator (U um den Ast, V entlang in Metern),
// Tangenten aus dem Mesh → Normalkarte wirkt richtig auf runden Ästen. Gleiche Entfernungslogik wie das Laub.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

global uniform vec3 veg_view_pos;

uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rough_tex : hint_roughness_r, filter_linear_mipmap, repeat_enable;
uniform bool has_rough = true;
uniform vec4 tint : source_color = vec4(1.0);
uniform vec2 uv_scale = vec2(1.0, 1.0);
uniform float normal_strength = 1.0;
uniform bool use_instance_custom = false;
uniform float min_dist = 0.0;
uniform float max_dist = 100000.0;

instance uniform vec4 variation = vec4(1.0, 1.0, 1.0, 0.0);

varying vec3 v_tint;

void vertex() {
	vec3 origin = MODEL_MATRIX[3].xyz;
	vec4 vr = variation;
	if (use_instance_custom) {
		vr = INSTANCE_CUSTOM;
	}
	// Rinde nur leicht mit der Laubfarbe variieren
	v_tint = mix(vec3(1.0), vr.rgb, 0.25);
	float d = distance(veg_view_pos.xz, origin.xz);
	VERTEX *= step(min_dist, d) * step(d, max_dist);
}

void fragment() {
	vec2 uv = UV * uv_scale;
	ALBEDO = texture(albedo_tex, uv).rgb * tint.rgb * v_tint;
	NORMAL_MAP = texture(normal_tex, uv).rgb;
	NORMAL_MAP_DEPTH = normal_strength;
	ROUGHNESS = has_rough ? texture(rough_tex, uv).r : 0.85;
	AO = COLOR.r;
	SPECULAR = 0.3;
}

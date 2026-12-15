// Kern der Hecken und Kugelsträucher (G6a): geschlossene, leicht unregelmäßige Form mit dichtem Laub
// (Triplanar in Weltkoordinaten, nahtlose Heckenlaub-Textur). Darüber liegen in der Nähe einzelne Blattkarten.
// Unten dunkler (Vertexfarbe R = Verdeckung), Gegenlicht leicht durchscheinend.
shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

global uniform vec3 veg_view_pos;

uniform sampler2D leaves : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec4 tint : source_color = vec4(1.0);
uniform float tile = 0.55;
uniform bool use_instance_custom = false;
uniform float max_dist = 100000.0;
uniform float shrink_band = 0.0;

instance uniform vec4 variation = vec4(1.0, 1.0, 1.0, 0.0);

varying vec3 v_wpos;
varying vec3 v_wnrm;
varying vec3 v_tint;

void vertex() {
	vec3 origin = MODEL_MATRIX[3].xyz;
	vec4 vr = variation;
	if (use_instance_custom) {
		vr = INSTANCE_CUSTOM;
	}
	v_tint = vr.rgb;
	float d = distance(veg_view_pos.xz, origin.xz);
	float keep = step(d, max_dist);
	if (shrink_band > 0.0) {
		keep *= 1.0 - smoothstep(max_dist - shrink_band, max_dist, d);
	}
	VERTEX *= keep;
	v_wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	v_wnrm = normalize(mat3(MODEL_MATRIX) * NORMAL);
}

void fragment() {
	vec3 bl = pow(abs(v_wnrm), vec3(4.0));
	bl /= max(dot(bl, vec3(1.0)), 0.0001);
	vec3 c = texture(leaves, v_wpos.zy / tile).rgb * bl.x
		+ texture(leaves, v_wpos.xz / tile + 0.37).rgb * bl.y
		+ texture(leaves, v_wpos.xy / tile + 0.71).rgb * bl.z;
	// Licht- und Schattenzonen im Laub: hellere Blätter stehen vor, dunkle Lücken liegen tiefer
	float lum = dot(c, vec3(0.3, 0.55, 0.15));
	vec3 col = c * tint.rgb * v_tint;
	ALBEDO = col;
	AO = COLOR.r * mix(0.55, 1.0, smoothstep(0.05, 0.35, lum));
	AO_LIGHT_AFFECT = 0.4;
	ROUGHNESS = 0.82;
	SPECULAR = 0.3;
	BACKLIGHT = col * 0.25;
}

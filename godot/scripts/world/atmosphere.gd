class_name Atmosphere
extends Node
## Atmosphäre und Tageszeit (Phase 10).
##  - Tageszeit aus der Spieluhr des Kerns (offline: eigene Uhr ab 10:00; Startparameter --time=HH:MM hält sie fest).
##  - Sonne (Stand, Farbe, Stärke), Mond bei Nacht, Himmel, Umgebungslicht, Dunst mit Luftperspektive.
##  - Nacht: Straßenlaternen und Fenster leuchten, ein Pool echter Lichter folgt den nächsten Laternen,
##    Scheinwerfer (world_main/Traffic über night_changed).
##  - Grafikeinstellungen: Schatten, Umgebungsverdeckung, indirektes Licht, Reflexionen, Glühen, Volumennebel,
##    Kantenglättung, Renderauflösung, Sichtweite, Mipmap-Bias.

signal night_changed(n: float)

var env: Environment
var sky_mat: ProceduralSkyMaterial
var sun: DirectionalLight3D
var gfx: GraphicsSettings
var kit: WorldKit
var lamp_heads: Array[Vector3] = []
var pool: Array[OmniLight3D] = []
var minute := 600.0
var fixed_minute := -1.0
var night := 0.0
var elevation := 45.0
var camera_provider: Callable
var _acc := 0.0
var _pool_acc := 0.0
var _last_key := -1


func setup(parent: Node3D, world_kit: WorldKit, settings: GraphicsSettings, heads: Array[Vector3]) -> void:
	kit = world_kit
	gfx = settings
	lamp_heads = heads
	env = Environment.new()
	sky_mat = ProceduralSkyMaterial.new()
	sky_mat.sun_angle_max = 30.0
	sky_mat.sky_curve = 0.12
	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.radiance_size = Sky.RADIANCE_SIZE_256
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_AGX
	env.tonemap_exposure = 1.0
	env.adjustment_enabled = true
	env.adjustment_contrast = 1.06
	env.adjustment_saturation = 1.08
	env.fog_enabled = true
	env.fog_aerial_perspective = 0.45
	env.fog_sky_affect = 0.25
	env.glow_hdr_threshold = 1.4
	env.glow_bloom = 0.0
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_ADDITIVE
	env.glow_strength = 0.8
	env.ssao_radius = 1.3
	env.ssao_intensity = 1.8
	env.ssao_power = 1.4
	env.ssil_radius = 4.0
	env.ssil_intensity = 0.8
	env.ssr_max_steps = 48
	env.ssr_fade_out = 1.6
	env.volumetric_fog_density = 0.006
	env.volumetric_fog_albedo = Color("e6ecf2")
	env.volumetric_fog_length = 96.0
	var we := WorldEnvironment.new()
	we.environment = env
	parent.add_child(we)
	sun = DirectionalLight3D.new()
	sun.name = "Sonne"
	sun.shadow_enabled = true
	sun.shadow_blur = 1.4
	sun.directional_shadow_blend_splits = true
	parent.add_child(sun)
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--time="):
			var hm := a.get_slice("=", 1)
			fixed_minute = float(int(hm.get_slice(":", 0)) * 60 + int(hm.get_slice(":", 1)))
	for i in 14:
		var l := OmniLight3D.new()
		l.name = "Nachtlicht%d" % i
		l.omni_range = 15.0
		l.omni_attenuation = 1.2
		l.light_color = Color("ffd9a0")
		l.light_energy = 0.0
		l.shadow_enabled = false
		l.visible = false
		parent.add_child(l)
		pool.append(l)
	update_time(true)


## ---------------------------------------------------------------- Grafikeinstellungen
func apply_graphics(vp: Viewport, cameras: Array) -> void:
	var r_sh := GraphicsSettings.rank(gfx.schatten)
	sun.shadow_enabled = r_sh > 0
	if r_sh > 0:
		sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS if r_sh <= 2 else DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
		sun.directional_shadow_max_distance = gfx.shadow_distance()
		RenderingServer.directional_shadow_atlas_set_size([1024, 2048, 4096, 4096, 8192][r_sh], true)
	var r_li := GraphicsSettings.rank(gfx.beleuchtung)
	env.ssao_enabled = r_li >= 2
	env.ssil_enabled = r_li >= 3
	var r_fx := GraphicsSettings.rank(gfx.effekte)
	env.glow_enabled = r_fx >= 2
	env.ssr_enabled = r_fx >= 3
	env.volumetric_fog_enabled = r_fx >= 4
	vp.msaa_3d = [Viewport.MSAA_DISABLED, Viewport.MSAA_DISABLED, Viewport.MSAA_DISABLED, Viewport.MSAA_2X, Viewport.MSAA_4X][r_fx]
	vp.screen_space_aa = Viewport.SCREEN_SPACE_AA_FXAA if r_fx <= 2 else Viewport.SCREEN_SPACE_AA_DISABLED
	vp.use_taa = false
	var scale := float(gfx.aufloesung) / 100.0
	vp.scaling_3d_mode = Viewport.SCALING_3D_MODE_FSR if scale < 0.999 else Viewport.SCALING_3D_MODE_BILINEAR
	vp.scaling_3d_scale = scale
	vp.texture_mipmap_bias = gfx.mipmap_bias()
	vp.use_occlusion_culling = true
	var far := gfx.view_distance()
	for c in cameras:
		if c is Camera3D:
			(c as Camera3D).far = far + 120.0
	env.fog_density = 0.55 / far
	for l in pool:
		l.visible = false
	_last_key = -1
	update_time(true)


## ---------------------------------------------------------------- Tageszeit
func current_minute() -> float:
	if fixed_minute >= 0.0:
		return fixed_minute
	if CoreClient.online and CoreClient.clock.has("minute"):
		return float(CoreClient.clock.minute)
	return minute


func _process(delta: float) -> void:
	if fixed_minute < 0.0 and not CoreClient.online:
		minute = fmod(minute + delta, 1440.0)  # offline: 1 Spielminute je Sekunde wie im Kern
	_acc += delta
	if _acc >= 0.5:
		_acc = 0.0
		update_time(false)
	_pool_acc += delta
	if _pool_acc >= 0.4:
		_pool_acc = 0.0
		_update_pool()


static func _smooth(a: float, b: float, x: float) -> float:
	return smoothstep(a, b, x)


func update_time(force: bool) -> void:
	var m := current_minute()
	var key := int(m)
	if key == _last_key and not force:
		return
	_last_key = key
	# Sonnenbogen 6:00–20:30 (Sommer), Höchststand ~58° gegen 13:15
	var t := (m - 360.0) / 870.0
	elevation = sin(clampf(t, -0.2, 1.2) * PI) * 58.0
	var day := _smooth(-4.0, 14.0, elevation)
	var dusk := clampf(1.0 - absf(elevation - 4.0) / 12.0, 0.0, 1.0)
	var new_night := 1.0 - _smooth(-6.0, 6.0, elevation)
	if elevation > -3.0:
		sun.rotation_degrees = Vector3(-maxf(elevation, 2.0), lerpf(110.0, 250.0, clampf(t, 0.0, 1.0)), 0)
		sun.light_energy = lerpf(0.0, 1.4, _smooth(-3.0, 22.0, elevation))
		sun.light_color = Color("ff9a52").lerp(Color("fff3e0"), _smooth(0.0, 25.0, elevation))
	else:
		# Mondlicht
		sun.rotation_degrees = Vector3(-42.0, 205.0, 0)
		sun.light_energy = 0.14
		sun.light_color = Color("9fb6ff")
	var top := Color("0b1226").lerp(Color("3f72be"), day)
	var horizon := Color("1b2338").lerp(Color("b8cde2"), day).lerp(Color("eaa576"), dusk * 0.75)
	sky_mat.sky_top_color = top
	sky_mat.sky_horizon_color = horizon
	sky_mat.ground_horizon_color = horizon.darkened(0.15)
	sky_mat.ground_bottom_color = Color("2a2724").lerp(Color("5f5b55"), day)
	sky_mat.sky_energy_multiplier = lerpf(0.35, 1.0, day)
	sky_mat.sun_angle_max = 30.0
	env.ambient_light_energy = lerpf(0.22, 0.78, day)
	env.fog_light_color = horizon
	env.fog_light_energy = lerpf(0.3, 1.0, day)
	env.tonemap_exposure = lerpf(1.25, 1.0, day)
	env.glow_intensity = lerpf(0.35, 0.45, day)
	if absf(new_night - night) > 0.01 or force:
		night = new_night
		_apply_night()
		night_changed.emit(night)


## Leuchtende Laternen und Fenster
func _apply_night() -> void:
	var lamp := kit.material("streetlamp") as StandardMaterial3D
	lamp.emission_energy_multiplier = lerpf(0.15, 7.0, night)
	for key in kit.materials.keys():
		if str(key).begins_with("fac:") and (kit.materials[key] as StandardMaterial3D).emission_enabled:
			(kit.materials[key] as StandardMaterial3D).emission_energy_multiplier = night * 1.4
	if night < 0.05:
		for l in pool:
			l.visible = false


## Pool echter Lichter auf die nächsten Laternen setzen (nur bei Nacht)
func _update_pool() -> void:
	var count := gfx.night_lights() if night > 0.05 else 0
	if count == 0 or lamp_heads.is_empty():
		for l in pool:
			l.visible = false
		return
	var cam: Vector3 = camera_provider.call() if camera_provider.is_valid() else Vector3.ZERO
	var sorted := lamp_heads.duplicate()
	sorted.sort_custom(func(a: Vector3, b: Vector3) -> bool: return a.distance_squared_to(cam) < b.distance_squared_to(cam))
	for i in pool.size():
		var l := pool[i]
		if i < count and i < sorted.size():
			l.global_position = sorted[i] + Vector3(0, -0.4, 0)
			l.light_energy = 2.4 * night
			l.visible = true
		else:
			l.visible = false

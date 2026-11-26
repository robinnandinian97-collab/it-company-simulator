class_name Atmosphere
extends Node
## Atmosphäre und Tageszeit (Phase 10).
##  - Tageszeit aus der Spieluhr des Kerns (offline: eigene Uhr ab 10:00; Startparameter --time=HH:MM hält sie fest).
##  - Sonne (Stand, Farbe, Stärke), Mond bei Nacht, Himmel, Umgebungslicht, Dunst mit Luftperspektive.
##  - Nacht: Straßenlaternen und Fenster leuchten, ein Pool echter Lichter folgt den nächsten Laternen,
##    Scheinwerfer (world_main/Traffic über night_changed).
##  - Grafikeinstellungen: Schatten, Umgebungsverdeckung, indirektes Licht, Reflexionen, Glühen, Volumennebel,
##    Kantenglättung, Renderauflösung, Sichtweite, Mipmap-Bias.
##  - G1 (GRAPHICS_UPGRADE.md): Himmel als eigener Shader mit Wolken (gfx/sky.gdshader), Tonemapping ACES oder AgX
##    (Startparameter --tonemap=aces|agx für den Vergleich),
##    Bodendunst mit Höhenabfall, Schatten-Kaskaden bis 300 m, TAA/SMAA/FSR 2, Anisotropie je Texturstufe.

signal night_changed(n: float)

const SKY_SHADER := preload("res://scripts/gfx/sky.gdshader")
## Tonemapping (Entscheidung nach Bildvergleich in G1, siehe GRAPHICS_UPGRADE.md)
const DEFAULT_TONEMAP := Environment.TONE_MAPPER_ACES

var env: Environment
var sky_mat: ShaderMaterial
var world_env: WorldEnvironment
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
	sky_mat = ShaderMaterial.new()
	sky_mat.shader = SKY_SHADER
	var sky := Sky.new()
	sky.sky_material = sky_mat
	sky.radiance_size = Sky.RADIANCE_SIZE_256
	# Umgebungs-Map verteilt über mehrere Frames neu berechnen (Wolken/Tageszeit ändern sich langsam)
	sky.process_mode = Sky.PROCESS_MODE_INCREMENTAL
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = DEFAULT_TONEMAP
	env.tonemap_white = 6.0
	env.tonemap_exposure = 1.0
	env.adjustment_enabled = true
	env.adjustment_contrast = 1.06
	env.adjustment_saturation = 1.08
	env.fog_enabled = true
	env.fog_aerial_perspective = 0.45
	env.fog_sky_affect = 0.25
	# Bodendunst: dichter in Bodennähe, nach oben abnehmend
	env.fog_height = 4.0
	env.fog_height_density = 0.02
	env.fog_sun_scatter = 0.15
	env.glow_hdr_threshold = 1.4
	env.glow_bloom = 0.0
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_SOFTLIGHT
	env.glow_strength = 0.9
	env.set_glow_level(0, 0.0)
	env.set_glow_level(2, 1.0)
	env.set_glow_level(4, 0.6)
	env.set_glow_level(5, 0.3)
	env.ssao_radius = 1.3
	env.ssao_intensity = 1.8
	env.ssao_power = 1.4
	env.ssao_detail = 0.6
	env.ssil_radius = 4.0
	env.ssil_intensity = 0.8
	env.ssr_max_steps = 32
	env.ssr_fade_in = 0.15
	env.ssr_fade_out = 1.6
	env.ssr_depth_tolerance = 0.3
	env.volumetric_fog_density = 0.006
	env.volumetric_fog_albedo = Color("e6ecf2")
	env.volumetric_fog_length = 96.0
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--tonemap="):
			env.tonemap_mode = Environment.TONE_MAPPER_AGX if a.get_slice("=", 1) == "agx" else Environment.TONE_MAPPER_ACES
	world_env = WorldEnvironment.new()
	world_env.environment = env
	parent.add_child(world_env)
	sun = DirectionalLight3D.new()
	sun.name = "Sonne"
	sun.shadow_enabled = true
	sun.shadow_blur = 1.4
	sun.shadow_normal_bias = 1.2
	sun.directional_shadow_blend_splits = true
	sun.directional_shadow_fade_start = 0.85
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
		sun.directional_shadow_mode = DirectionalLight3D.SHADOW_PARALLEL_2_SPLITS if gfx.shadow_splits() == 2 else DirectionalLight3D.SHADOW_PARALLEL_4_SPLITS
		sun.directional_shadow_max_distance = gfx.shadow_distance()
		# Kaskaden enger an der Kamera: scharfe Schatten in der Nähe, lange Reichweite für Gebäude/Bäume
		sun.directional_shadow_split_1 = 0.06
		sun.directional_shadow_split_2 = 0.18
		sun.directional_shadow_split_3 = 0.45
		RenderingServer.directional_shadow_atlas_set_size(gfx.shadow_atlas(), true)
	env.ssao_enabled = gfx.ssao()
	env.ssil_enabled = gfx.ssil()
	env.ssr_enabled = gfx.ssr()
	env.ssr_max_steps = gfx.ssr_steps()
	env.glow_enabled = gfx.glow()
	env.volumetric_fog_enabled = gfx.volumetric_fog()
	sky_mat.set_shader_parameter("cloud_octaves", gfx.cloud_octaves())
	vp.msaa_3d = gfx.msaa()
	vp.screen_space_aa = gfx.screen_space_aa()
	var scale := float(gfx.aufloesung) / 100.0
	vp.scaling_3d_mode = gfx.scaling_mode()
	vp.scaling_3d_scale = scale
	# FSR 2.2 bringt eigene zeitliche Kantenglättung mit – TAA nur bei voller Auflösung
	vp.use_taa = gfx.taa() and vp.scaling_3d_mode != Viewport.SCALING_3D_MODE_FSR2
	vp.use_debanding = true
	vp.texture_mipmap_bias = gfx.mipmap_bias()
	vp.anisotropic_filtering_level = gfx.anisotropy()
	vp.use_occlusion_culling = true
	# Anzeige: VSync und FPS-Begrenzung (nur im Fenster; Headless-Tests ohne Bildschirm überspringen)
	if DisplayServer.get_name() != "headless":
		DisplayServer.window_set_vsync_mode(gfx.vsync_mode())
	Engine.max_fps = gfx.fps_limit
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
## G9c: Kamera im Keller (unter der Welt) – kein Tageslicht, kaum Umgebungslicht, kein Nebel (wie im Hauptspiel)
var underground := false
var _fog_saved := true
var _vfog_saved := false


func set_underground(on: bool) -> void:
	if on == underground:
		return
	underground = on
	if on:
		_fog_saved = env.fog_enabled
		_vfog_saved = env.volumetric_fog_enabled
		env.fog_enabled = false
		env.volumetric_fog_enabled = false
	else:
		env.fog_enabled = _fog_saved
		env.volumetric_fog_enabled = _vfog_saved
	update_time(true)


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
	var s := SkyModel.sky_at(m)
	elevation = s.elevation
	var day: float = s.day
	var new_night: float = s.night
	sun.rotation_degrees = s.rot
	sun.light_energy = s.sun_energy
	sun.light_color = s.sun_color
	var horizon: Color = s.horizon
	sky_mat.set_shader_parameter("top_color", s.top)
	sky_mat.set_shader_parameter("horizon_color", horizon)
	sky_mat.set_shader_parameter("ground_color", s.ground)
	sky_mat.set_shader_parameter("sky_energy", lerpf(0.35, 1.0, day))
	sky_mat.set_shader_parameter("day", day)
	sky_mat.set_shader_parameter("dusk", s.dusk)
	# Wolken ziehen langsam mit der Spieluhr (≈ 1 Wolkenbreite je Spielstunde), Bedeckung schwankt über den Tag
	var hours := m / 60.0
	sky_mat.set_shader_parameter("cloud_offset", Vector2(hours * 0.55, hours * 0.18))
	sky_mat.set_shader_parameter("cloud_coverage", 0.38 + 0.12 * sin(hours * 0.7))
	# Nachts weniger Himmels-Grundlicht als im Modell (Fassaden sonst gleichmäßig hell) – Laternen und Fenster tragen das Bild
	env.ambient_light_energy = s.ambient * lerpf(0.45, 1.0, day)
	env.fog_light_color = horizon
	env.fog_light_energy = lerpf(0.3, 1.0, day)
	env.tonemap_exposure = s.exposure
	env.glow_intensity = lerpf(0.35, 0.45, day)
	if underground:
		sun.light_energy = 0.0
		env.ambient_light_energy = 0.06
		env.tonemap_exposure = 1.0
	if absf(new_night - night) > 0.01 or force:
		night = new_night
		_apply_night()
		# Lichterpool sofort nachziehen (nicht erst beim nächsten 0,4-s-Takt) – Laternen gehen ohne Verzögerung an
		_pool_acc = 0.0
		_update_pool()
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

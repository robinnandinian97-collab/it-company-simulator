extends SceneTree
## Figurenstil „toon“ – Beispielcharakter und Vielfalt in einer eigenen kleinen Bühne (ohne Spielwelt und Kern).
## Aufruf (mit Fenster, für Bilder):
##   node scripts/godot.mjs --resolution 1280x720 --script res://scripts/tests/figur_showcase.gd -- --out=ORDNER
## Bilder: beispiel_kopf, beispiel_ganz, mimik, vielfalt, vergleich (klassisch ↔ toon), bewegung.
## Mit --check: nur Aufbau prüfen (headless möglich), Ausgabe „FIGUREN OK“.

## Beispielcharakter – Grundlage aller menschlichen NPCs im Stil „toon“
const BEISPIEL := {
	"figure": "m", "body": "normal", "age": "erwachsen", "height": 1.0, "skin": 2, "face": 0, "eyes": 1,
	"hair": "locken", "hairColor": "#5a3520", "beard": "kinnbart", "top": "hemd", "topColor": "#3f7a8c",
	"top2": "#3f7a8c", "logo": false, "bottom": "jeans", "bottomColor": "#2f4f80", "shoes": "sneaker",
	"shoeColor": "#e8e4dc", "glasses": "rund", "headwear": "keine", "headwearColor": "#1f2228", "audio": "keins",
	"extra": "keins",
}

var humans: Array[Human] = []
var cam: Camera3D
var stage: Node3D
var out := "user://figuren"
var check := false


func _initialize() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="):
			out = a.get_slice("=", 1)
		if a == "--check":
			check = true
	_run.call_deferred()


func _process(delta: float) -> bool:
	for h in humans:
		h.update(delta)
	return false


func _spawn(look: Dictionary, pos: Vector3, seed_in: int, style := "toon") -> Human:
	Human.set_style(style)
	var h := Human.create(look, seed_in)
	stage.add_child(h)
	h.position = pos
	humans.append(h)
	return h


func _stage() -> void:
	stage = Node3D.new()
	root.add_child(stage)
	var env := WorldEnvironment.new()
	var e := Environment.new()
	var sky := Sky.new()
	var sm := ProceduralSkyMaterial.new()
	sm.sky_top_color = Color("#6f9fd6")
	sm.sky_horizon_color = Color("#cfdcea")
	sky.sky_material = sm
	e.background_mode = Environment.BG_SKY
	e.sky = sky
	e.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	e.ambient_light_energy = 0.9
	e.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	e.ssao_enabled = true
	env.environment = e
	stage.add_child(env)
	var sun := DirectionalLight3D.new()
	sun.rotation = Vector3(deg_to_rad(-48.0), deg_to_rad(205.0), 0.0)
	sun.light_energy = 1.25
	sun.shadow_enabled = true
	stage.add_child(sun)
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(80, 40)
	ground.mesh = pm
	var gmat := StandardMaterial3D.new()
	gmat.albedo_color = Color("#a9a59c")
	ground.material_override = gmat
	stage.add_child(ground)
	var wall := MeshInstance3D.new()
	var bm := BoxMesh.new()
	bm.size = Vector3(80, 6, 0.3)
	wall.mesh = bm
	var wmat := StandardMaterial3D.new()
	wmat.albedo_color = Color("#7d5a66")
	wall.material_override = wmat
	wall.position = Vector3(0, 3, 2.2)
	stage.add_child(wall)
	cam = Camera3D.new()
	cam.fov = 40.0
	stage.add_child(cam)
	cam.make_current()


func _shot(name: String, pos: Vector3, target: Vector3, frames := 20) -> void:
	cam.position = pos
	cam.look_at(target, Vector3.UP)
	for i in frames:
		await process_frame
	if check:
		return
	root.get_texture().get_image().save_png(out.path_join("%s.png" % name))
	print("FIGURSHOT %s" % name)


func _run() -> void:
	if not check:
		DirAccess.make_dir_recursive_absolute(out)
	_stage()
	var walkers: Array = Human.people_data().get("crowd", {}).get("walkers", [])
	# 1) Beispielcharakter (x = 0)
	var ex := _spawn(BEISPIEL, Vector3(0, 0, 0), 11)
	ex.expression = "gluecklich"
	# 2) Mimik (x = 6 … 10): neutral, fröhlich, wütend, müde, überrascht
	var exprs := ["neutral", "gluecklich", "wuetend", "muede", "ueberrascht"]
	for i in exprs.size():
		var h := _spawn(BEISPIEL, Vector3(6.0 + i * 0.75, 0, 0), 20 + i)
		h.expression = exprs[i]
	# 3) Vielfalt (x = 16 …): zufällige NPCs aus dem Passanten-Generator
	var n := mini(10, walkers.size())
	for i in n:
		_spawn(walkers[i * 3 % walkers.size()].look, Vector3(16.0 + i * 0.9, 0, 0), int(walkers[i * 3 % walkers.size()].get("seed", i)))
	# 4) Vergleich klassisch ↔ toon (x = -8 / -7)
	var cl := _spawn(BEISPIEL, Vector3(-8.0, 0, 0), 11, "klassisch")
	cl.expression = "gluecklich"
	var tn := _spawn(BEISPIEL, Vector3(-7.1, 0, 0), 11, "toon")
	tn.expression = "gluecklich"
	# 5) Bewegung (x = 32 …): gehen, winken, telefonieren, Arme verschränkt
	var moves := [["gehen", ""], ["stehen", "winken"], ["stehen", "telefonieren"], ["stehen", "verschraenkt"]]
	for i in moves.size():
		var h := _spawn(walkers[(i * 5 + 1) % walkers.size()].look, Vector3(32.0 + i * 1.0, 0, 0), 40 + i)
		h.set_motion(moves[i][0], moves[i][1])
		h.speed = 1.35 if moves[i][0] == "gehen" else 0.0
	Human.set_style("toon")
	if check:
		var ok := ex.eyes != null and ex.toon and cl.eyes == null and not cl.toon
		var hy := ex.head.global_position.y if ex.head else 0.0
		print("FIGUREN %s (Figuren: %d, Kopfhöhe toon %.2f m)" % ["OK" if ok else "FEHLER", humans.size(), hy])
		quit(0 if ok else 1)
		return
	# Figuren blicken nach −Z → Kamera davor (negatives z)
	await _shot("beispiel_kopf", Vector3(0.25, 1.75, -1.05), Vector3(0, 1.68, 0), 40)
	await _shot("beispiel_ganz", Vector3(0.9, 1.3, -3.2), Vector3(0, 0.95, 0))
	await _shot("mimik", Vector3(7.5, 1.72, -2.3), Vector3(7.5, 1.66, 0))
	await _shot("vielfalt", Vector3(20.05, 1.5, -6.2), Vector3(20.05, 0.95, 0))
	await _shot("vergleich", Vector3(-7.55, 1.35, -3.0), Vector3(-7.55, 1.05, 0))
	await _shot("bewegung", Vector3(33.5, 1.4, -4.6), Vector3(33.5, 0.95, 0), 40)
	quit(0)

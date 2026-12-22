extends SceneTree
## Figurenstil „toon“ – Beispielcharakter und Vielfalt in einer eigenen kleinen Bühne (ohne Spielwelt und Kern).
## Aufruf (mit Fenster, für Bilder):
##   node scripts/godot.mjs --resolution 1280x720 --script res://scripts/tests/figur_showcase.gd -- --out=ORDNER
## Bilder: beispiel_kopf, beispiel_ganz, mimik, vielfalt, vergleich (klassisch ↔ toon), bewegung,
##   kleidung_vorn/kleidung_hinten (alle Oberteile), kopf_zubehoer (Kopfbedeckungen, Hals), extras (Taschen, Kamera …),
##   kopfformen/kopfformen_w/kopfformen_hut/kopfformen_seite (Kopfformen), rumpf/rumpf_seite/rumpf_nah (Cartoon-Rumpf).
##   frisuren_* (C7: vorn, hinten, mit Kopfbedeckung, klassischer Stil).
##   baerte_* (C8: vorn, fröhlich schräg, klassischer Stil).
##   brillen_* (C9: vorn, schräg, klassischer Stil).
## Mit --check: nur Aufbau prüfen (headless möglich), Ausgabe „FIGUREN OK“.

## Beispielcharakter – Grundlage aller menschlichen NPCs im Stil „toon“
const BEISPIEL := {
	"figure": "m", "body": "normal", "age": "erwachsen", "height": 1.0, "skin": 2, "face": 0, "eyes": 1,
	"hair": "locken", "hairColor": "#5a3520", "beard": "kinnbart", "top": "hemd", "topColor": "#3f7a8c",
	"top2": "#3f7a8c", "logo": false, "bottom": "jeans", "bottomColor": "#2f4f80", "shoes": "sneaker",
	"shoeColor": "#e8e4dc", "glasses": "rund", "headwear": "keine", "headwearColor": "#1f2228", "audio": "keins",
	"extra": "keins", "neck": "keins", "neckColor": "#b23a32", "headShape": "oval",
}

## Oberteile der Kleidungsreihe: [Oberteil, Farbe, Zweitfarbe, Hose, Logo, Hals, Statur]
const TOPS := [
	["hoodie", "#1f2228", "#1f2228", "jeans", true, "keins", "m"], ["tshirt", "#b23a32", "#eceff2", "shorts", false, "keins", "w"],
	["polo", "#2f5fa8", "#2f5fa8", "chino", true, "keins", "m"], ["hemd", "#eceff2", "#eceff2", "jeans", false, "keins", "m"],
	["bluse", "#cbb89a", "#cbb89a", "rock", false, "keins", "w"], ["anzug", "#24324f", "#b23a32", "anzughose", false, "keins", "m"],
	["anzug", "#1a1c20", "#1a1c20", "anzughose", false, "fliege", "m"], ["arbeitsjacke", "#24324f", "#3a3f47", "cargo", true, "keins", "m"],
	["warnweste", "#ff7a1a", "#3a3f47", "cargo", false, "keins", "m"], ["mantel", "#6b4a32", "#eceff2", "chino", false, "schal", "m"],
	["uniform", "#1b2333", "#7fa3d8", "cargo", false, "keins", "m"], ["strickjacke", "#6c4a8c", "#eceff2", "rock", false, "keins", "w"],
	["collegejacke", "#3f7a4a", "#eceff2", "jeans", false, "keins", "m"], ["trainingsjacke", "#2f5fa8", "#eceff2", "jogginghose", false, "keins", "w"],
	["weste", "#3f7a4a", "#8a9097", "jeans", false, "keins", "m"], ["kleid", "#8a2a4a", "#8a2a4a", "jeans", false, "keins", "w"],
	["bauchfrei", "#eceff2", "#eceff2", "jeans", false, "keins", "w"], ["weste", "#24324f", "#eceff2", "chino", false, "schal", "w"],
]
## Kopfbedeckungen und Hals: [Kopfbedeckung, Farbe, Hals, Halsfarbe]
const HEADS := [
	["cap", "#b23a32", "keins", ""], ["muetze", "#3a3f47", "keins", ""], ["bommelmuetze", "#b23a32", "schal", "#eceff2"],
	["schiebermuetze", "#6b7040", "keins", ""], ["stirnband", "#2f5fa8", "keins", ""], ["hut", "#5a5048", "schal", "#24324f"],
	["helm", "#f2c230", "keins", ""], ["polizei", "#1b2333", "keins", ""], ["kapuze", "#3a3f47", "keins", ""], ["keine", "", "fliege", "#b23a32"],
]
## Extras (z = −14): [Extra, Oberteil, Farbe]
const EXTRAS := [
	["kette", "tshirt", "#1f2228"], ["werkzeugtasche", "arbeitsjacke", "#6b7040"], ["umhaengetasche", "hemd", "#3d5a80"],
	["aktentasche", "anzug", "#3a3f47"], ["rucksack", "hoodie", "#8a9097"], ["handtasche", "bluse", "#eceff2"],
	["einkaufstasche", "mantel", "#cbb89a"], ["kamera", "polo", "#e8c440"],
]

## Kopfformen (z = 30 …): je Form maskulin, feminin, mit Kopfbedeckung, seitlich
const SHAPES := ["oval", "rund", "eckig", "lang", "birne", "herz"]

## Frisuren aus C7 (z = 62 vorn, 70 hinten, 78 mit Kopfbedeckung, 86 klassischer Stil)
const HAIRS := ["stoppeln", "halbglatze", "tolle", "igel", "irokese", "afro", "dreads", "pixie", "pony", "wellen", "zoepfe", "flechtzopf", "doppeldutt"]
## Bärte aus C8 (z = 94 vorn, 102 fröhlich und schräg, 110 klassischer Stil)
const BEARDS := ["walross", "zwirbel", "hufeisen", "henriquatre", "unterlippe", "koteletten", "kinnriemen", "ziegenbart", "langbart", "flechtbart", "vollbart", "schnurrbart"]

## Brillen aus C9 (z = 118 vorn, 126 schräg, 134 klassischer Stil)
const GLASSES := ["nickel", "horn", "katzenauge", "randlos", "browline", "lesebrille", "schutzbrille", "pilot", "rundsonne", "sport", "herz", "sonne"]

var humans: Array[Human] = []
var cam: Camera3D
var stage: Node3D
var out := "user://figuren"
var check := false
## --only=PRÄFIX: nur Aufnahmen, deren Name so beginnt
var only := ""


func _initialize() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="):
			out = a.get_slice("=", 1)
		if a.begins_with("--only="):
			only = a.get_slice("=", 1)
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
	if only != "" and not name.begins_with(only):
		return
	cam.position = pos
	cam.look_at(target, Vector3.UP)
	for i in frames:
		await process_frame
	if check:
		return
	# erst nach einem fertig gezeichneten Bild mit der neuen Kamera speichern
	await RenderingServer.frame_post_draw
	await RenderingServer.frame_post_draw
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
	# 6) Kleidung (x = 44 …): alle Oberteile; Kopfbedeckungen (z = 6); Extras (z = −14)
	for i in TOPS.size():
		var t: Array = TOPS[i]
		var lk := BEISPIEL.duplicate()
		lk.merge({"top": t[0], "topColor": t[1], "top2": t[2], "bottom": t[3], "bottomColor": "#2f4f80" if t[3] == "jeans" else "#2a2d33", "logo": t[4], "neck": t[5], "figure": t[6], "glasses": "keine", "beard": "keiner" if t[6] == "w" else "stoppel", "hair": "pferdeschwanz" if t[6] == "w" else "kurz"}, true)
		_spawn(lk, Vector3(44.0 + i * 0.85, 0, 0), 60 + i)
		# Rückansicht: gleiche Reihe gedreht (x = 70 …)
		_spawn(lk, Vector3(70.0 + i * 0.85, 0, 0), 60 + i).rotation.y = PI
	for i in HEADS.size():
		var hd: Array = HEADS[i]
		var lk := BEISPIEL.duplicate()
		lk.merge({"headwear": hd[0], "headwearColor": hd[1] if hd[1] != "" else "#1f2228", "neck": hd[2], "neckColor": hd[3] if hd[3] != "" else "#b23a32", "top": "hoodie" if hd[0] == "kapuze" else ("anzug" if hd[2] == "fliege" else "tshirt"), "topColor": hd[1] if hd[0] == "kapuze" else "#8a9097", "glasses": "keine"}, true)
		_spawn(lk, Vector3(44.0 + i * 0.85, 0, 6.0), 80 + i)
	for i in EXTRAS.size():
		var ex_: Array = EXTRAS[i]
		var lk := BEISPIEL.duplicate()
		lk.merge({"extra": ex_[0], "top": ex_[1], "topColor": ex_[2], "top2": "#b23a32", "glasses": "keine", "figure": "w" if ex_[0] == "handtasche" else "m", "hair": "lang" if ex_[0] == "handtasche" else "kurz", "beard": "keiner"}, true)
		_spawn(lk, Vector3(44.0 + i * 0.95, 0, -14.0), 90 + i)
	# 7) Kopfformen (x = 44 …): Reihen z = 30 (m), 38 (w), 46 (mit Kopfbedeckung), 54 (seitlich)
	var hats := ["cap", "muetze", "hut", "bommelmuetze", "helm", "schiebermuetze"]
	for i in SHAPES.size():
		var base := BEISPIEL.duplicate()
		base.merge({"headShape": SHAPES[i], "glasses": "keine", "top": "tshirt", "topColor": "#8a9097"}, true)
		var m := base.duplicate()
		m.merge({"hair": ["kurz", "scheitel", "undercut", "kurz", "glatze", "locken"][i], "beard": ["keiner", "stoppel", "keiner", "schnurrbart", "vollbart", "keiner"][i], "skin": [2, 0, 4, 1, 5, 3][i]}, true)
		_spawn(m, Vector3(44.0 + i * 0.95, 0, 30.0), 100 + i)
		var w := base.duplicate()
		w.merge({"figure": "w", "beard": "keiner", "hair": ["bob", "pferdeschwanz", "dutt", "lang", "locken", "bob"][i], "hairColor": ["#5c3a22", "#1c1714", "#b98a52", "#3b2618", "#8a3324", "#dcbc80"][i], "skin": [1, 3, 0, 6, 2, 4][i]}, true)
		_spawn(w, Vector3(44.0 + i * 0.95, 0, 38.0), 210 + i * 13)
		var h := m.duplicate()
		h.merge({"headwear": hats[i], "headwearColor": ["#b23a32", "#3a3f47", "#5a5048", "#2f5fa8", "#f2c230", "#6b7040"][i], "glasses": "eckig" if i % 2 == 0 else "keine"}, true)
		_spawn(h, Vector3(44.0 + i * 0.95, 0, 46.0), 120 + i)
		_spawn(m, Vector3(44.0 + i * 0.95, 0, 54.0), 100 + i).rotation.y = -PI / 2.0
	# 8) Rumpf (z = −30): Körperformen und Statur in engem Shirt, vorn und seitlich (x = 44 … / 52 …)
	var torsos := [["m", "schlank"], ["m", "normal"], ["m", "kraeftig"], ["m", "rundlich"], ["w", "schlank"], ["w", "normal"], ["w", "rundlich"]]
	for i in torsos.size():
		var lk := BEISPIEL.duplicate()
		lk.merge({"figure": torsos[i][0], "body": torsos[i][1], "top": "tshirt", "topColor": ["#b23a32", "#2f5fa8", "#3f7a4a", "#e8c440", "#6c4a8c", "#eceff2", "#e07a2c"][i], "glasses": "keine", "beard": "keiner", "hair": "pferdeschwanz" if torsos[i][0] == "w" else "kurz"}, true)
		_spawn(lk, Vector3(44.0 + i * 0.9, 0, -30.0), 140 + i * 17)
		_spawn(lk, Vector3(52.0 + i * 0.9, 0, -30.0), 140 + i * 17).rotation.y = -PI / 2.0
	# 9) Frisuren (x = 44 …)
	for style: String in ["toon", "klassisch"]:
		for i in HAIRS.size():
			var lk := BEISPIEL.duplicate()
			var fem := i >= 7
			lk.merge({"hair": HAIRS[i], "figure": "w" if fem else "m", "beard": "keiner", "glasses": "keine", "top": "tshirt", "topColor": "#8a9097", "headShape": SHAPES[i % SHAPES.size()], "skin": [2, 0, 1, 2, 3, 5, 6, 1, 3, 0, 2, 4, 5][i], "hairColor": ["#3b2618", "#8f8f8f", "#1c1714", "#b98a52", "#8a3324", "#1c1714", "#3b2618", "#dcbc80", "#1c1714", "#8a3324", "#b98a52", "#3b2618", "#5c3a22"][i]}, true)
			var p := Vector3(44.0 + i * 0.95, 0, 62.0)
			if style != "toon":
				_spawn(lk, p + Vector3(0, 0, 24.0), 240 + i, style)
				continue
			_spawn(lk, p, 240 + i)
			_spawn(lk, p + Vector3(0, 0, 8.0), 240 + i).rotation.y = PI * 0.85
			var hd: Array = HEADS[i % 9]
			lk.merge({"headwear": hd[0], "headwearColor": hd[1]}, true)
			_spawn(lk, p + Vector3(0, 0, 16.0), 240 + i)
	# 10) Bärte (x = 44 …)
	for i in BEARDS.size():
		var lk := BEISPIEL.duplicate()
		lk.merge({"beard": BEARDS[i], "hair": ["kurz", "tolle", "stoppeln", "scheitel", "igel", "locken"][i % 6], "glasses": "keine", "top": "tshirt", "topColor": "#8a9097", "headShape": SHAPES[(i + i / 6) % SHAPES.size()], "skin": [2, 0, 3, 1, 5, 2][i % 6], "hairColor": ["#8f8f8f", "#1c1714", "#5c3a22", "#b98a52", "#1c1714", "#8a3324"][i % 6]}, true)
		var p := Vector3(44.0 + i * 0.95, 0, 94.0)
		_spawn(lk, p, 270 + i)
		var hp := _spawn(lk, p + Vector3(0, 0, 8.0), 270 + i)
		hp.rotation.y = 0.7
		hp.expression = "gluecklich"
		_spawn(lk, p + Vector3(0, 0, 16.0), 270 + i, "klassisch")
	# 11) Brillen (x = 44 …)
	for i in GLASSES.size():
		var fem: bool = GLASSES[i] in ["katzenauge", "herz", "randlos", "rundsonne"]
		var lk := BEISPIEL.duplicate()
		lk.merge({"glasses": GLASSES[i], "figure": "w" if fem else "m", "beard": "keiner", "hair": ["bob", "pferdeschwanz", "pixie", "lang"][i % 4] if fem else ["kurz", "tolle", "stoppeln", "scheitel", "igel"][i % 5], "top": "tshirt", "topColor": "#8a9097", "headShape": SHAPES[i % SHAPES.size()], "skin": [2, 0, 3, 1, 5, 2][i % 6], "hairColor": ["#5c3a22", "#1c1714", "#b98a52", "#8a3324", "#1c1714", "#8f8f8f"][i % 6]}, true)
		if GLASSES[i] == "schutzbrille":
			lk.merge({"headwear": "helm", "headwearColor": "#f2c230"}, true)
		# Kamera steht nah: Figuren enger zusammen
		var p := Vector3(44.0 + i * 0.6, 0, 118.0)
		_spawn(lk, p, 300 + i)
		var gp := _spawn(lk, p + Vector3(0, 0, 8.0), 300 + i)
		gp.rotation.y = 0.8
		gp.expression = "gluecklich"
		_spawn(lk, p + Vector3(0, 0, 16.0), 300 + i, "klassisch")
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
	var kx := 44.0 + (TOPS.size() - 1) * 0.85 * 0.5
	await _shot("kleidung_vorn", Vector3(kx, 1.45, -9.0), Vector3(kx, 1.0, 0))
	await _shot("kleidung_nah", Vector3(46.1, 1.4, -3.4), Vector3(46.1, 1.1, 0))
	await _shot("kleidung_nah2", Vector3(50.35, 1.4, -3.4), Vector3(50.35, 1.1, 0))
	await _shot("kleidung_nah3", Vector3(54.6, 1.4, -3.4), Vector3(54.6, 1.1, 0))
	await _shot("kleidung_bund", Vector3(54.4, 1.05, -1.9), Vector3(54.4, 0.9, 0))
	await _shot("kleidung_bund2", Vector3(51.3, 1.05, -1.9), Vector3(51.3, 0.9, 0))
	await _shot("kleidung_hinten", Vector3(kx + 26.0, 1.45, -9.0), Vector3(kx + 26.0, 1.0, 0))
	await _shot("kleidung_hinten_nah", Vector3(72.1, 1.4, -3.4), Vector3(72.1, 1.1, 0))
	var hx := 44.0 + (HEADS.size() - 1) * 0.85 * 0.5
	await _shot("kopf_zubehoer", Vector3(hx, 1.6, 6.0 - 5.2), Vector3(hx, 1.45, 6.0))
	var ex_x := 44.0 + (EXTRAS.size() - 1) * 0.95 * 0.5
	await _shot("extras", Vector3(ex_x, 1.35, -14.0 - 6.4), Vector3(ex_x, 1.0, -14.0))
	await _shot("extras_nah", Vector3(48.3, 1.4, -14.0 - 2.6), Vector3(48.3, 1.15, -14.0))
	await _shot("extras_nah2", Vector3(50.2, 1.4, -14.0 - 2.6), Vector3(50.2, 1.15, -14.0))
	var sx := 44.0 + (SHAPES.size() - 1) * 0.95 * 0.5
	await _shot("kopfformen", Vector3(sx, 1.8, 30.0 - 5.0), Vector3(sx, 1.62, 30.0))
	await _shot("kopfformen_w", Vector3(sx, 1.75, 38.0 - 5.0), Vector3(sx, 1.58, 38.0))
	await _shot("kopfformen_hut", Vector3(sx, 1.82, 46.0 - 5.0), Vector3(sx, 1.66, 46.0))
	await _shot("kopfformen_nah", Vector3(sx + 0.5, 1.78, 30.0 - 2.2), Vector3(sx + 0.5, 1.68, 30.0))
	await _shot("kopfformen_seite", Vector3(sx, 1.8, 54.0 - 5.0), Vector3(sx, 1.62, 54.0))
	for part in 3:
		var fx := 45.4 + part * 4.3
		await _shot("frisuren_vorn%d" % (part + 1), Vector3(fx, 1.8, 62.0 - 3.1), Vector3(fx, 1.62, 62.0), 45)
		await _shot("frisuren_hinten%d" % (part + 1), Vector3(fx, 1.8, 70.0 - 3.1), Vector3(fx, 1.55, 70.0), 45)
		await _shot("frisuren_seite%d" % (part + 1), Vector3(fx - 3.4, 1.9, 62.0 - 1.4), Vector3(fx, 1.6, 62.0), 45)
		await _shot("frisuren_hut%d" % (part + 1), Vector3(fx, 1.8, 78.0 - 3.1), Vector3(fx, 1.62, 78.0), 45)
	await _shot("frisuren_klassisch", Vector3(49.7, 1.75, 86.0 - 7.0), Vector3(49.7, 1.4, 86.0), 45)
	for part in 3:
		var bx := 45.4 + part * 3.8
		await _shot("baerte_vorn%d" % (part + 1), Vector3(bx, 1.55, 94.0 - 2.7), Vector3(bx, 1.5, 94.0), 45)
		await _shot("baerte_froh%d" % (part + 1), Vector3(bx, 1.55, 102.0 - 2.7), Vector3(bx, 1.5, 102.0), 45)
		await _shot("baerte_klassisch%d" % (part + 1), Vector3(bx, 1.6, 110.0 - 2.7), Vector3(bx, 1.55, 110.0), 45)
	for part in 3:
		var gx := 44.9 + part * 2.4
		await _shot("brillen_vorn%d" % (part + 1), Vector3(gx, 1.62, 118.0 - 1.75), Vector3(gx, 1.62, 118.0), 45)
		await _shot("brillen_schraeg%d" % (part + 1), Vector3(gx, 1.62, 126.0 - 1.75), Vector3(gx, 1.62, 126.0), 45)
		await _shot("brillen_klassisch%d" % (part + 1), Vector3(gx, 1.62, 134.0 - 1.75), Vector3(gx, 1.62, 134.0), 45)
	await _shot("rumpf", Vector3(46.7, 1.3, -30.0 - 4.6), Vector3(46.7, 1.05, -30.0))
	await _shot("rumpf_seite", Vector3(54.7, 1.3, -30.0 - 4.6), Vector3(54.7, 1.05, -30.0))
	await _shot("rumpf_hals", Vector3(45.25, 1.42, -30.0 - 0.75), Vector3(44.9, 1.3, -30.0))
	await _shot("rumpf_nah", Vector3(45.0, 1.3, -30.0 - 2.0), Vector3(45.0, 1.15, -30.0))
	quit(0)

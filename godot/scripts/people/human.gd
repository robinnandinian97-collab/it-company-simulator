class_name Human
extends Node3D
## Geriggter Mensch (G8) – Port von `createHuman` (src/world/characters/human.ts):
##   Körper = Menschenmodell mit Skelett und Motion-Capture-Animationen (HumanBody), Kleidung je Körperregion,
##   Körperbau über Knochenskalierung, Kopf aus dem Baukasten (HeadBuilder) am Kopfknochen mit Gesicht und Mimik,
##   Brust (feminine Figur), Rucksack, Taschen, Telefon/Handy/Becher/Paket an den Händen.
##   Animationen: Stehen, Reden, Gehen, förmlich Gehen, Joggen, Sprinten, Sitzen (überblendet, Tempo an die echte
##   Geschwindigkeit angepasst → kein Rutschen); Gesten über der Animation; Blick, Blinzeln, Mund beim Sprechen.
## Steuerung wie im Hauptspiel: `set_motion(motion, action)`, `speed`, `look_yaw`, `expression`, `talking`, `update(dt)`.
## Blickrichtung der Figur: −Z (Drehung um Y wie im Hauptspiel).

const NATIVE := {"Walk": 1.35, "Walk_Formal": 1.25, "Jog_Fwd": 3.1, "Sprint": 5.6}
const EXPR := {"neutral": 0, "gluecklich": 1, "wuetend": 2, "muede": 3, "ueberrascht": 4}
const SHORT := ["tshirt", "polo", "bauchfrei", "kleid"]

static var _people_data := {}
## Figurenstil: "toon" (Standard, stilisierte Cartoon-Figuren) oder "klassisch" (G8); Startparameter --figuren=klassisch|toon
static var _style := ""

var look: Dictionary
var seed_value := 0
var body_scale := 1.0
var motion := "stehen"
var action := ""
var speed := 0.0
var expression := "neutral"
var talking := false
var look_yaw := 0.0
var look_pitch := 0.0
var carry := false
var cup_on := false

var model: Node3D
var skeleton: Skeleton3D
var body: MeshInstance3D
var head: MeshInstance3D
var face: MeshInstance3D
## Augäpfel (nur Stil „toon“)
var eyes: MeshInstance3D
var toon := false
var _eye_state := Vector4.ZERO
var anim: AnimationPlayer
var poser: HumanPoser
var current_clip := ""
var _formal := false
var _t := 0.0
var _blink_at := 2.0
var _blink_until := 0.0
var _mouth_at := 0.0
var _mouth := false
var _gesture := 0.0
var _last_action := ""
var _look := 0.0
var _face_key := ""
var _phone: MeshInstance3D
var _cup: MeshInstance3D
var _box: MeshInstance3D
var _hanging: Array = []      ## [MeshInstance3D, Knochen]
var _shadows := true
var _dt := 0.0
## Weltlage der Hände nach Gesten (letzte Skelett-Aktualisierung; Godot setzt die Knochen danach zurück)
var hand_r := Vector3.ZERO
var hand_l := Vector3.ZERO


static func people_data() -> Dictionary:
	if _people_data.is_empty():
		var f := FileAccess.open("res://data/people.json", FileAccess.READ)
		if f:
			_people_data = JSON.parse_string(f.get_as_text())
	return _people_data


static func skin_tones() -> Array:
	return (people_data().get("palettes", {}) as Dictionary).get("skin", ["#e2ad86"])


## Aktiver Figurenstil (für alle danach erzeugten Figuren)
static func style() -> String:
	if _style == "":
		_style = "toon"
		for a in OS.get_cmdline_user_args():
			if a.begins_with("--figuren="):
				_style = a.get_slice("=", 1)
	return _style


static func set_style(s: String) -> void:
	_style = s


static func create(l: Dictionary, seed_in := 0) -> Human:
	var h := Human.new()
	h.look = l
	h.seed_value = seed_in
	h.name = "Mensch"
	h._build()
	return h


func _build() -> void:
	var hb := HumanBody.shared()
	if not hb.ok:
		return
	_formal = str(look.get("top", "")) in ["anzug", "mantel"]
	toon = style() == "toon"
	model = hb.scene.instantiate() as Node3D
	model.name = "Modell"
	model.rotation.y = PI     # Modell blickt nach +Z – Figuren blicken nach −Z
	body_scale = 1.8 * float(look.get("height", 1.0)) / hb.height
	if toon:
		body_scale *= 0.93     # der große Kopf macht die Figur höher
	model.scale = Vector3.ONE * body_scale
	add_child(model)
	skeleton = model.find_children("*", "Skeleton3D", true, false)[0]
	body = skeleton.find_children("*", "MeshInstance3D", true, false)[0]
	body.mesh = (hb.toon_mesh_w if str(look.get("figure", "m")) == "w" else hb.toon_mesh) if toon else hb.mesh
	body.skin = hb.skin
	body.material_override = _cloth_material(toon)
	body.custom_aabb = AABB(Vector3(-1.0, -0.2, -1.0), Vector3(2.0, 2.4, 2.0))
	_apply_colors()
	anim = model.find_children("*", "AnimationPlayer", true, false)[0]
	anim.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
	poser = HumanPoser.new()
	poser.name = "Haltung"
	poser.human = self
	poser.skel = skeleton
	skeleton.add_child(poser)
	_body_build()
	_attach_head(hb)
	_attach_extras(hb)
	_t = (seed_value % 89) * 0.37
	# erster Lidschlag je Figur versetzt (0,8–3,8 s) – sonst blinzeln alle gleichzeitig erzeugten Figuren im Takt
	_blink_at = _t + 0.8 + float(posmod(seed_value * 7, 31)) / 10.0
	update(0.0)


static var _cloth: ShaderMaterial
static var _cloth_toon: ShaderMaterial


static func _cloth_material(toon_on := false) -> ShaderMaterial:
	if _cloth == null:
		_cloth = ShaderMaterial.new()
		_cloth.shader = load("res://scripts/people/cloth.gdshader")
		_cloth_toon = ShaderMaterial.new()
		_cloth_toon.shader = _cloth.shader
		_cloth_toon.set_shader_parameter("toon", true)
	return _cloth_toon if toon_on else _cloth


static func _lin(c: Color) -> Vector3:
	var l := c.srgb_to_linear()
	return Vector3(l.r, l.g, l.b)


## RGB ↔ HSL (wie Three.js Color.offsetHSL im sRGB-Raum)
static func _offset_hsl(c: Color, dh: float, ds: float, dl: float) -> Color:
	var mx := maxf(c.r, maxf(c.g, c.b))
	var mn := minf(c.r, minf(c.g, c.b))
	var l := (mx + mn) / 2.0
	var h := 0.0
	var s := 0.0
	if mx != mn:
		var d := mx - mn
		s = d / (2.0 - mx - mn) if l > 0.5 else d / (mx + mn)
		if mx == c.r:
			h = (c.g - c.b) / d + (6.0 if c.g < c.b else 0.0)
		elif mx == c.g:
			h = (c.b - c.r) / d + 2.0
		else:
			h = (c.r - c.g) / d + 4.0
		h /= 6.0
	h = fposmod(h + dh, 1.0)
	s = clampf(s + ds, 0.0, 1.0)
	l = clampf(l + dl, 0.0, 1.0)
	if s == 0.0:
		return Color(l, l, l)
	var q := l * (1.0 + s) if l < 0.5 else l + s - l * s
	var p := 2.0 * l - q
	var f := func(t: float) -> float:
		t = fposmod(t, 1.0)
		if t < 1.0 / 6.0:
			return p + (q - p) * 6.0 * t
		if t < 0.5:
			return q
		if t < 2.0 / 3.0:
			return p + (q - p) * (2.0 / 3.0 - t) * 6.0
		return p
	return Color(f.call(h + 1.0 / 3.0), f.call(h), f.call(h - 1.0 / 3.0))


## Farben je Körperregion – wie regionColors im Hauptspiel
func region_colors() -> Array[Color]:
	var tones := skin_tones()
	var skin := Color(str(tones[clampi(int(look.get("skin", 2)), 0, tones.size() - 1)]))
	var skin_l := skin.srgb_to_linear()
	var apart := func(hex: String) -> Color:
		var c := Color(hex)
		var cl := c.srgb_to_linear()
		var d := Vector3(cl.r - skin_l.r, cl.g - skin_l.g, cl.b - skin_l.b).length()
		if d < 0.32:
			var sl := (skin.get_luminance())
			c = _offset_hsl(c, 0.02, -0.05, -0.28 if sl > 0.45 else 0.25)
		return c
	var top_k := str(look.get("top", "hoodie"))
	var top: Color = apart.call(str(look.get("topColor", "#333333")))
	var sleeve: Color = apart.call(str(look.get("top2", "#333333")) if top_k in ["collegejacke", "uniform", "warnweste", "weste"] else str(look.get("topColor", "#333333")))
	var bottom: Color = apart.call(str(look.get("bottomColor", "#333333")))
	if look.get("bottomColor") == look.get("topColor") and top_k != "uniform" and top_k != "arbeitsjacke":
		bottom = _offset_hsl(bottom, 0, -0.05, -0.25)
	var shoe := Color(str(look.get("shoeColor", "#222222")))
	var dress := top_k == "kleid" or str(look.get("bottom", "")) == "rock"
	var skirt := str(look.get("bottom", "")) == "shorts" or dress
	var short := top_k in SHORT
	var coat := top_k == "mantel"
	return [
		skin,
		top,
		(skin if top_k == "bauchfrei" else top) if short and top_k != "polo" else sleeve,
		skin if short else sleeve,
		top if coat else (skin if dress else bottom),
		skin if skirt else bottom,
		shoe,
		skin,
		skin if top_k == "bauchfrei" else top,
		skin,
	]


func _apply_colors() -> void:
	var c := region_colors()
	var names := ["r_skin", "r_top", "r_upper", "r_lower", "r_thigh", "r_shin", "r_shoe", "", "r_belly", "r_hand"]
	for i in names.size():
		if names[i] != "":
			body.set_instance_shader_parameter(names[i], _lin(c[i]))
	var bottom := str(look.get("bottom", ""))
	var belt_on := bottom in ["jeans", "chino", "anzughose", "cargo", "shorts"] and not str(look.get("top", "")) in ["mantel", "hoodie", "warnweste", "arbeitsjacke", "collegejacke", "trainingsjacke", "strickjacke", "weste", "kleid"]
	body.set_instance_shader_parameter("belt", Vector2(HumanBody.shared().belt_y, 1.0 if belt_on else 0.0))
	body.set_instance_shader_parameter("belt_color", _lin(Color("#1a1614" if bottom == "anzughose" else ("#16181c" if toon and str(look.get("top", "")) == "uniform" else "#4a3424"))))
	# C6 (Stil „toon“): Bund und Rock auf dem Körper – starre Ringe am Bauchknochen steckten in der Hüfte
	var cuff := Outfit.cuff(look) if toon else Color(0, 0, 0, 0)
	body.set_instance_shader_parameter("cuff", Vector4(cuff.r, cuff.g, cuff.b, cuff.a))
	var sk := Vector4.ZERO
	if toon and (str(look.get("top", "")) == "kleid" or bottom == "rock"):
		var sc := _lin(Color(str(look.get("topColor" if str(look.get("top", "")) == "kleid" else "bottomColor", "#333333"))))
		sk = Vector4(sc.x, sc.y, sc.z, Outfit.HEM_Y)
	body.set_instance_shader_parameter("skirt", sk)


## Körperbau über Knochenskalierung (Kinder zurückskaliert, damit Kopf und Arme normal bleiben)
func _body_build() -> void:
	var w := str(look.get("figure", "m")) == "w"
	var bshape := str(look.get("body", "normal"))
	var build: float = {"schlank": 0.93, "normal": 1.0, "kraeftig": 1.08, "rundlich": 1.12}.get(bshape, 1.0)
	var sc := {}
	var scale_bone := func(n: String, s: Vector3, compensate: Array) -> void:
		var b := poser.bone(n)
		if b < 0:
			return
		sc[b] = (sc.get(b, Vector3.ONE) as Vector3) * s
		for c: String in compensate:
			var cb := poser.bone(c)
			if cb >= 0:
				sc[cb] = (sc.get(cb, Vector3.ONE) as Vector3) / s
	var s3 := Vector3((0.88 if w else 0.99) * build, 1, (0.93 if w else 0.98) * (1.12 if bshape == "rundlich" else build))
	scale_bone.call("DEF-spine.003", s3, ["DEF-neck"])
	for side in ["L", "R"]:
		scale_bone.call("DEF-shoulder." + side, Vector3(0.92, 0.94, 0.92) if w else Vector3.ONE, ["DEF-upper_arm." + side])
	var belly: float = {"rundlich": 1.2, "kraeftig": 1.06, "schlank": 0.92}.get(bshape, 1.0)
	var s1 := Vector3(belly * (0.94 if w else 1.0), 1, belly)
	scale_bone.call("DEF-spine.001", s1, ["DEF-spine.002"])
	scale_bone.call("DEF-hips", Vector3(1.07 if w else 1.0, 1, 1.04 if w else 1.0), ["DEF-spine.001", "DEF-thigh.L", "DEF-thigh.R"])
	for side in ["L", "R"]:
		var limb := (0.88 if w else 1.0) * (0.92 if bshape == "schlank" else (1.08 if bshape == "kraeftig" else 1.0))
		scale_bone.call("DEF-upper_arm." + side, Vector3(limb, 1, limb), ["DEF-forearm." + side])
		var lt := limb * (1.04 if w else 1.0)
		scale_bone.call("DEF-thigh." + side, Vector3(lt, 1, lt), ["DEF-shin." + side])
	if toon:
		# Cartoon-Proportionen: schmaler Oberkörper, dünne, etwas längere Arme, schlanke Beine, größere Hände
		scale_bone.call("DEF-spine.003", Vector3(0.84, 1, 0.86), ["DEF-neck"])
		scale_bone.call("DEF-spine.001", Vector3(0.88, 1, 0.9), ["DEF-spine.002"])
		# C4: Mitte (spine.002) als Mittelwert von Bauch und Brust – sonst Wulst/Knick unter der Brust, und starr an der
		# Brust befestigte Teile (Knopfleisten) verschwinden in der Haut
		var s2 := (s1 * Vector3(0.88, 1, 0.9) + s3 * Vector3(0.84, 1, 0.86)) * 0.5
		scale_bone.call("DEF-spine.002", s2, ["DEF-spine.003"])
		for side in ["L", "R"]:
			scale_bone.call("DEF-upper_arm." + side, Vector3(0.74, 1.08, 0.74), ["DEF-forearm." + side])
			scale_bone.call("DEF-forearm." + side, Vector3(0.74, 1.08, 0.74), ["DEF-hand." + side])
			scale_bone.call("DEF-hand." + side, Vector3(1.15, 1.15, 1.15), [])
			scale_bone.call("DEF-thigh." + side, Vector3(0.86, 1, 0.86), ["DEF-shin." + side])
			scale_bone.call("DEF-shin." + side, Vector3(0.84, 1, 0.84), ["DEF-foot." + side])
	for b: int in sc.keys():
		if (sc[b] as Vector3).is_equal_approx(Vector3.ONE):
			sc.erase(b)
	poser.scales = sc


## Gegenstand starr an einen Knochen: Lage in Koordinaten der GLB-Datei (Ruhelage), Drehung um Y, Skalierung
func _attach(bone_name: String, node: Node3D, model_pos: Vector3, rot_y := 0.0, s := 1.0) -> void:
	var hb := HumanBody.shared()
	var bi := skeleton.find_bone(bone_name)
	if bi < 0:
		return
	var ba := BoneAttachment3D.new()
	ba.bone_name = bone_name
	skeleton.add_child(ba)
	var tgt := Transform3D(Basis(Vector3.UP, rot_y).scaled(Vector3(s, s, s)), model_pos)
	node.transform = (hb.skel_to_model * skeleton.get_bone_global_rest(bi)).affine_inverse() * tgt
	ba.add_child(node)


func _attach_head(hb: HumanBody) -> void:
	var holder := Node3D.new()
	holder.name = "Kopf"
	# Stil „toon“: alles am Kopf (Kopf, Gesicht, Augen, Haare, Brille, Mütze) über einen Zwischenknoten vergrößert
	var parent := holder
	var hlook := look
	if toon:
		parent = Node3D.new()
		parent.name = "Toon"
		parent.scale = Vector3(1.0, HeadBuilder.TOON_KY, 1.0) * HeadBuilder.TOON_K
		holder.add_child(parent)
		hlook = look.duplicate()
		hlook["_toon"] = true
	head = MeshInstance3D.new()
	head.mesh = HeadBuilder.head_mesh(hlook, skin_tones())
	head.material_override = HeadBuilder.shared_material(toon)
	parent.add_child(head)
	face = MeshInstance3D.new()
	face.name = "Gesicht"
	face.mesh = HeadBuilder.face_mesh(str(look.get("headShape", "oval")))
	face.material_override = _face_material()
	face.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	face.visibility_range_end = 30.0
	face.sorting_offset = 0.05
	parent.add_child(face)
	if toon:
		eyes = MeshInstance3D.new()
		eyes.name = "Augen"
		eyes.mesh = HeadBuilder.eyes_mesh(str(look.get("headShape", "oval")))
		eyes.material_override = _eyes_material()
		eyes.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		eyes.visibility_range_end = 45.0
		parent.add_child(eyes)
	var hs := (hb.head_height * 1.02) / (HeadBuilder.HEAD_R * HeadBuilder.HEAD_SY * 2.0)
	var hc := hb.head_center
	_attach("DEF-head", holder, Vector3(hc.x, hc.y - HeadBuilder.HEAD_CY * hs + 0.005, hc.z + 0.006), PI, hs)
	var tones := skin_tones()
	var eye_pal: Array = (people_data().get("palettes", {}) as Dictionary).get("eyes", ["#4a2e1a"])
	var hair := str(look.get("hairColor", "#1c1714"))
	var beard := str(look.get("beard", "keiner"))
	var sc := Color(str(tones[clampi(int(look.get("skin", 2)), 0, tones.size() - 1)]))
	var ec := Color(str(eye_pal[clampi(int(look.get("eyes", 0)), 0, eye_pal.size() - 1)]))
	var hcol := Color(hair)
	face.set_instance_shader_parameter("f_skin", Vector3(sc.r, sc.g, sc.b))
	face.set_instance_shader_parameter("f_eye", Vector3(ec.r, ec.g, ec.b))
	face.set_instance_shader_parameter("f_brow", Vector3(hcol.r, hcol.g, hcol.b))
	face.set_instance_shader_parameter("f_stubble", Vector4(hcol.r, hcol.g, hcol.b, 1.0 if beard in ["stoppel", "vollbart", "langbart", "flechtbart"] else 0.0))
	face.set_instance_shader_parameter("f_params", Vector4(int(look.get("face", 0)) % 6, 1.0 if str(look.get("figure", "m")) == "w" else 0.0, 1.0 if str(look.get("age", "")) == "alt" else 0.0, 0.0))
	face.set_instance_shader_parameter("f_state", Vector2.ZERO)
	face.set_instance_shader_parameter("f_toon", 1.0 if toon else 0.0)
	if eyes:
		var sl := sc.srgb_to_linear()
		var el := ec.srgb_to_linear()
		eyes.set_instance_shader_parameter("e_skin", Vector3(sl.r, sl.g, sl.b))
		eyes.set_instance_shader_parameter("e_iris", Vector3(el.r, el.g, el.b))
		eyes.set_instance_shader_parameter("e_misc", Vector2(1.0 if str(look.get("figure", "m")) == "w" else 0.0, [1.0, 0.9, 1.1, 0.95, 1.05, 0.85][int(look.get("face", 0)) % 6]))
		eyes.set_instance_shader_parameter("e_state", Vector4.ZERO)


static var _face_mat: ShaderMaterial


static var _eyes_mat: ShaderMaterial


static func _eyes_material() -> ShaderMaterial:
	if _eyes_mat == null:
		_eyes_mat = ShaderMaterial.new()
		_eyes_mat.shader = load("res://scripts/people/eyes.gdshader")
	return _eyes_mat


static func _face_material() -> ShaderMaterial:
	if _face_mat == null:
		_face_mat = ShaderMaterial.new()
		_face_mat.shader = load("res://scripts/people/face.gdshader")
		_face_mat.render_priority = 1
	return _face_mat


func _prop(kind: String, color := "") -> MeshInstance3D:
	var m := MeshInstance3D.new()
	m.mesh = HeadBuilder.prop_mesh(kind, color)
	m.material_override = HeadBuilder.shared_material(toon)
	m.name = kind
	return m


func _attach_extras(hb: HumanBody) -> void:
	var chest := skeleton.find_bone("DEF-spine.003")
	var chest_y := (hb.skel_to_model * skeleton.get_bone_global_rest(chest)).origin.y if chest >= 0 else 1.3
	var colors := region_colors()
	if str(look.get("figure", "m")) == "w" and chest >= 0:
		# Stil „toon“: Brust ist Teil des Körper-Meshes (HumanBody.toon_mesh_w)
		if not toon:
			_attach("DEF-spine.003", _prop("bust", "#" + colors[1].to_html(false)), Vector3(0, chest_y + 0.04, 0.085))
	# C2: Kleidungsdetails und Accessoires (Kragen, Krawatte, Taschen, Schal …) an Brust und Bauch;
	# C4 (Stil „toon“): Teile unter der Brust am mittleren Wirbel („mitte“), sonst leer und übersprungen
	for part: Array in [["brust", "DEF-spine.003"], ["mitte", "DEF-spine.002"], ["bauch", "DEF-spine.001"]]:
		var bi := hb.bone_names.find(part[1])
		if bi < 0:
			continue
		var org := hb.bone_rest_model[bi].origin
		var olook := look
		if toon:
			olook = look.duplicate()
			olook["_toon"] = true
		var om := Outfit.mesh(olook, part[0], org, skin_tones())
		if om.get_surface_count() == 0:
			continue
		var mi := MeshInstance3D.new()
		mi.name = "Kleidung_" + str(part[0])
		mi.mesh = om
		mi.material_override = HeadBuilder.shared_material(toon)
		mi.visibility_range_end = 60.0
		_attach(part[1], mi, org)
	var extra := str(look.get("extra", "keins"))
	if extra == "rucksack":
		_attach("DEF-spine.003", _prop("rucksack", ["#2f3a48", "#7a2f2f", "#3d5a3a", "#1e1f22", "#c8892e"][seed_value % 5]), Vector3(0, chest_y - 0.05, -0.17))
	var hang := func(side: String, kind: String) -> void:
		var b := skeleton.find_bone("DEF-hand." + side)
		if b < 0:
			return
		var col: String = ["#c9a77a", "#e8e2d2", "#3f6b4a", "#b23a32"][seed_value % 4] if kind == "shopping" else ("#3b2a1e" if kind == "brief" else "#6b3a2c")
		var m := _prop(kind, col)
		add_child(m)
		_hanging.append([m, b])
	if extra == "einkaufstasche":
		hang.call("R", "shopping")
	if extra == "handtasche":
		hang.call("L", "hand")
	if extra == "aktentasche":
		hang.call("L", "brief")
	_phone = _prop("phone")
	_cup = _prop("cup")
	_box = _prop("box")
	for p: MeshInstance3D in [_phone, _cup, _box]:
		p.visible = false
		add_child(p)


func set_motion(m: String, a := "") -> void:
	motion = m
	action = a


func carry_box(on: bool) -> void:
	carry = on


func hold_cup(on: bool) -> void:
	cup_on = on


## Schatten (in der Ferne abschalten)
func set_shadows(on: bool) -> void:
	if on == _shadows or body == null:
		return
	_shadows = on
	var mode := GeometryInstance3D.SHADOW_CASTING_SETTING_ON if on else GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	body.cast_shadow = mode
	head.cast_shadow = mode


func _play(clip: String, fade := 0.3) -> void:
	if clip == current_clip:
		return
	if not anim.has_animation(clip):
		clip = "Idle"
	anim.play(clip, fade if current_clip != "" else 0.0)
	# Phase je Figur verschieden (nicht alle im Gleichschritt)
	var len := anim.get_animation(clip).length
	anim.seek(float(seed_value % 97) / 97.0 * len, false)
	current_clip = clip


## Animation und Mimik fortschreiben (dt = seit dem letzten Aufruf vergangene Zeit)
func update(dt: float) -> void:
	if anim == null:
		return
	_t += dt
	_dt = dt
	var clip := "Idle"
	if motion == "gehen":
		clip = "Walk_Formal" if _formal else "Walk"
	elif motion == "rennen":
		clip = "Sprint" if speed > 4.2 else "Jog_Fwd"
	elif motion == "sitzen":
		clip = "Sitting_Talking" if talking or action == "sprechen" else "Sitting_Idle"
	elif action == "sprechen" or (talking and action == ""):
		clip = "Idle_Talking"
	_play(clip)
	# Sitz-Clip hat das Becken ~24 cm hinter dem Ursprung: Figur nach vorn auf die Sitzmitte holen
	model.position = Vector3(0, 0, -0.21 if motion == "sitzen" else 0.0)
	anim.speed_scale = clampf(speed / float(NATIVE[clip]), 0.5, 1.6) if NATIVE.has(clip) else 1.0
	if action != _last_action:
		_last_action = action
		_gesture = 0.0
	_gesture = minf(1.0, _gesture + dt * 3.5)
	anim.advance(dt)
	# Gesicht: Blinzeln, Mund
	if _t >= _blink_at:
		_blink_until = _t + 0.13
		_blink_at = _t + 2.0 + float((seed_value * 13 + int(floor(_t))) % 40) / 10.0
	var speaking := talking or action == "telefonieren" or action == "sprechen"
	if speaking and _t >= _mouth_at:
		_mouth = not _mouth
		_mouth_at = _t + (0.09 if _mouth else 0.07) + fmod(_t * 7.13, 0.12)
	elif not speaking:
		_mouth = false
	var blink := _t < _blink_until
	var key := "%s|%s|%s" % [expression, blink, _mouth]
	if key != _face_key:
		_face_key = key
		var p: Vector4 = face.get_instance_shader_parameter("f_params")
		p.w = EXPR.get(expression, 0)
		face.set_instance_shader_parameter("f_params", p)
		face.set_instance_shader_parameter("f_state", Vector2(1.0 if blink else 0.0, 1.0 if _mouth else 0.0))
	if eyes:
		# Pupillen folgen dem Blick (Kopfdrehung übernimmt den Rest), Lider wie die Mimik
		var gaze_x := clampf(look_yaw - _look * 0.8, -1.0, 1.0) * 0.6 + (sin(_t * 0.55) * 0.5 if action == "umschauen" else 0.0)
		var gaze_y := -0.5 if action == "handy" else clampf(look_pitch, -1.0, 1.0) * 0.5
		var es := Vector4(1.0 if blink else 0.0, EXPR.get(expression, 0), snappedf(gaze_x, 0.02), snappedf(gaze_y, 0.02))
		if not es.is_equal_approx(_eye_state):
			_eye_state = es
			eyes.set_instance_shader_parameter("e_state", es)


## Aufruf aus HumanPoser nach der Animation: Gesten, Blick, Gegenstände
func _pose(ps: HumanPoser, sk: Skeleton3D) -> void:
	var act := action if action != "" else ("tragen" if carry else "")
	var fwd := -global_transform.basis.z.normalized()
	var side := fwd.cross(Vector3.UP).normalized()
	var v := func(f: float, r: float, up: float) -> Vector3: return fwd * f + side * r + Vector3.UP * up
	var gw := _gesture * _gesture * (3.0 - 2.0 * _gesture)
	var arm := func(s: String, upper: Vector3, lower: Vector3, wgt: float) -> void:
		ps.aim(sk, ps.bone("DEF-upper_arm." + s), upper, wgt)
		ps.aim(sk, ps.bone("DEF-forearm." + s), lower, wgt)
	match act:
		"telefonieren":
			arm.call("R", v.call(0.35, 0.35, -0.6), v.call(-0.05, -0.25, 1), gw)
		"handy":
			arm.call("R", v.call(0.35, 0.15, -0.9), v.call(1, -0.25, 0.35), gw)
			arm.call("L", v.call(0.35, -0.15, -0.9), v.call(1, 0.25, 0.35), gw)
		"uhr":
			arm.call("L", v.call(0.3, -0.2, -0.9), v.call(0.75, 0.6, 0.35), gw)
		"tragen":
			arm.call("R", v.call(0.55, 0.1, -0.8), v.call(1, -0.35, 0.15), gw)
			arm.call("L", v.call(0.55, -0.1, -0.8), v.call(1, 0.35, 0.15), gw)
		"verschraenkt":
			arm.call("R", v.call(0.25, 0.25, -1), v.call(0.4, -1, 0.15), gw)
			arm.call("L", v.call(0.3, -0.25, -1), v.call(0.4, 1, 0.2), gw)
		"taschen":
			arm.call("R", v.call(-0.1, 0.25, -1), v.call(0.2, -0.15, -1), gw * 0.8)
			arm.call("L", v.call(-0.1, -0.25, -1), v.call(0.2, 0.15, -1), gw * 0.8)
		"kaffee":
			var sip := pow(maxf(0.0, sin(_t * 0.7)), 6.0)
			arm.call("R", v.call(0.35, 0.25, -0.9), v.call(0.6 - sip * 0.4, -0.35, 0.5 + sip), gw)
		"tippen":
			# Hände auf der Tastatur (Schreibtisch), leichtes Wippen
			var tp := sin(_t * 9.0) * 0.04
			arm.call("R", v.call(0.3, 0.12, -0.9), v.call(1, -0.15, -0.05 + tp), gw)
			arm.call("L", v.call(0.3, -0.12, -0.9), v.call(1, 0.15, -0.05 - tp), gw)
		"nachdenken":
			arm.call("R", v.call(0.35, 0.2, -0.85), v.call(0.2, -0.3, 1), gw)
		"jubeln":
			var j := sin(_t * 6.0) * 0.2
			arm.call("R", v.call(0.1, 0.35, 1), v.call(0.05, 0.1 + j, 1), gw)
			arm.call("L", v.call(0.1, -0.35, 1), v.call(0.05, -0.1 - j, 1), gw)
		"muede":
			arm.call("R", v.call(0.2, 0.3, 0.4), v.call(-0.1, -0.6, 0.6), gw * 0.9)
			arm.call("L", v.call(0.2, -0.3, 0.4), v.call(-0.1, 0.6, 0.6), gw * 0.9)
		"wuetend":
			arm.call("R", v.call(0.3, 0.3, -0.7), v.call(0.8, -0.2, 0.2 + absf(sin(_t * 5.0)) * 0.4), gw)
		"winken":
			arm.call("R", v.call(0.15, 0.55, 0.75), v.call(0.1, 0.25 + sin(_t * 9.0) * 0.35, 1), gw)
		"daumenhoch":
			arm.call("R", v.call(0.45, 0.25, -0.6), v.call(0.6, -0.1, 0.8), gw)
	# Kopf: Blick (Spielfigur), Umschauen, beim Handy nach unten
	var yaw := look_yaw
	if act == "umschauen":
		yaw += sin(_t * 0.55) * 0.75
	_look += (clampf(yaw, -1.1, 1.1) - _look) * minf(1.0, _dt * 5.0)
	var neck := ps.bone("DEF-neck")
	ps.turn(sk, neck, Vector3.UP, _look * 0.8)
	if act == "handy":
		ps.turn(sk, neck, side, -0.45 * gw)
	elif look_pitch != 0.0:
		ps.turn(sk, neck, side, -look_pitch)
	# Hände: Gegenstände
	var hr := ps.bone("DEF-hand.R")
	var hl := ps.bone("DEF-hand.L")
	if hr >= 0 and hl >= 0:
		hand_r = ps.bone_world(sk, hr)
		hand_l = ps.bone_world(sk, hl)
	_phone.visible = act == "telefonieren" or act == "handy"
	if _phone.visible and hr >= 0:
		_phone.global_position = ps.bone_world(sk, hr) + Vector3(0, 0.03, 0)
		_phone.rotation = Vector3(-1.1, 0, 0) if act == "handy" else Vector3.ZERO
	_cup.visible = cup_on
	if cup_on and hr >= 0:
		_cup.global_position = ps.bone_world(sk, hr) + Vector3(0, 0.04, 0)
	_box.visible = carry
	if carry and hr >= 0 and hl >= 0:
		_box.global_position = (ps.bone_world(sk, hr) + ps.bone_world(sk, hl)) * 0.5 + Vector3(0, 0.1, 0)
		_box.rotation = Vector3.ZERO
	for h: Array in _hanging:
		(h[0] as Node3D).global_position = ps.bone_world(sk, h[1]) - Vector3(0, 0.09, 0)

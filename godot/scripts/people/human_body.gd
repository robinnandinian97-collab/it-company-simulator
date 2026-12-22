class_name HumanBody
extends RefCounted
## Gemeinsame Daten aller Menschen (G8) – Port von `loadHumans` (src/world/characters/human.ts):
## Menschenmodell `mannequin.glb` (Quaternius „Universal Animation Library“, CC0, 53 Knochen) einmal laden und
## aufbereiten wie im Hauptspiel:
##   - Körperregionen je Eckpunkt aus dem stärksten Knochen (Haut, Oberteil, Ober-/Unterarm, Becken/Oberschenkel,
##     Unterschenkel, Schuh, Kopf (verdeckt), Bauch, Hand) → Kleidungsfarben im Shader,
##   - Proportionen eines normalen Menschen statt Gliederpuppe (Arme/Beine radial verschlanken, Brustkorb schmaler),
##   - Taubin-Glättung der Körperform und glatte Normalen über die Segmentgrenzen,
##   - Kopfmaße (Mitte, Höhe), Gesamthöhe und Gürtelhöhe,
##   - Stil „toon“ (C4): zweites Mesh `toon_mesh` mit Cartoon-Rumpf – Brust, Bauch und Rücken ohne Muskeln,
##     auf die glatte Fläche aus Outfit.TOON_* gezogen (Übergang zu Hals, Schultern und Becken weich).
## Ergebnis: ein ArrayMesh mit Skin-Gewichten (CUSTOM0 = Ruhelage xyz + Region) und die Animationen (Schleifen).

const MODEL := "res://assets/models/people/mannequin.glb"
const REGION := {"skin": 0, "top": 1, "upper": 2, "lower": 3, "thigh": 4, "shin": 5, "shoe": 6, "head": 7, "belly": 8, "hand": 9}
## Clips des Hauptspiels → Namen nach dem Godot-Import (Endung „_Loop“ entfernt)
const CLIPS := ["Idle", "Idle_Talking", "Walk", "Walk_Formal", "Jog_Fwd", "Sprint", "Sitting_Idle", "Sitting_Talking"]

static var _shared: HumanBody

var ok := false
var scene: PackedScene
var mesh: ArrayMesh
## Stil „toon“: gleiches Mesh mit Cartoon-Rumpf; feminin zusätzlich mit Brust
var toon_mesh: ArrayMesh
var toon_mesh_w: ArrayMesh
var skin: Skin
## Modellraum (glTF-Koordinaten): Kopfmitte, Kopfhöhe, Gesamthöhe, Gürtel
var head_center := Vector3.ZERO
var head_height := 0.25
var height := 1.8
var belt_y := 1.0
## Transformation Skelett → Modellraum (Rig-Knoten)
var skel_to_model := Transform3D()
var bone_names: PackedStringArray = []
var bone_rest_model: Array[Transform3D] = []


static func shared() -> HumanBody:
	if _shared == null:
		_shared = HumanBody.new()
		_shared._load()
	return _shared


func _load() -> void:
	scene = load(MODEL) as PackedScene
	if scene == null:
		push_warning("[Menschen] Modell fehlt: " + MODEL)
		return
	var root := scene.instantiate() as Node3D
	var sk: Skeleton3D = root.find_children("*", "Skeleton3D", true, false)[0]
	var mi: MeshInstance3D = sk.find_children("*", "MeshInstance3D", true, false)[0]
	skel_to_model = _to_root(sk, root)
	var mesh_to_model := _to_root(mi, root)
	for i in sk.get_bone_count():
		bone_names.append(sk.get_bone_name(i))
		bone_rest_model.append(skel_to_model * sk.get_bone_global_rest(i))
	skin = mi.skin
	# Schleifen für die Grundbewegungen (gemeinsame Animationsbibliothek)
	var ap: AnimationPlayer = root.find_children("*", "AnimationPlayer", true, false)[0]
	for n in CLIPS:
		if ap.has_animation(n):
			ap.get_animation(n).loop_mode = Animation.LOOP_LINEAR
	var src := mi.mesh as ArrayMesh
	var hips := sk.find_bone("DEF-hips")
	var hips_y := bone_rest_model[hips].origin.y if hips >= 0 else 1.0
	mesh = ArrayMesh.new()
	toon_mesh = ArrayMesh.new()
	toon_mesh_w = ArrayMesh.new()
	var head_sum := Vector3.ZERO
	var head_n := 0
	var head_min := INF
	var head_max := -INF
	var all_min := INF
	var all_max := -INF
	belt_y = -INF
	for si in src.get_surface_count():
		var arr := src.surface_get_arrays(si)
		var pos: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
		var bones: PackedInt32Array = arr[Mesh.ARRAY_BONES]
		var weights: PackedFloat32Array = arr[Mesh.ARRAY_WEIGHTS]
		var idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX]
		var n := pos.size()
		var region := PackedFloat32Array()
		region.resize(n)
		for i in n:
			var best := 0
			var bw := -1.0
			for k in 4:
				if weights[i * 4 + k] > bw:
					bw = weights[i * 4 + k]
					best = bones[i * 4 + k]
			var bname := skin.get_bind_name(best) if best < skin.get_bind_count() else &""
			region[i] = _region_of_bone(String(bname), (mesh_to_model * pos[i]).y, hips_y)
		_slim(pos, bones, weights, sk)
		_relax(pos, idx, region)
		var nor := _smooth_normals(pos, idx, arr[Mesh.ARRAY_NORMAL])
		var custom := PackedFloat32Array()
		custom.resize(n * 4)
		for i in n:
			var mp := mesh_to_model * pos[i]
			custom[i * 4] = mp.x
			custom[i * 4 + 1] = mp.y
			custom[i * 4 + 2] = mp.z
			custom[i * 4 + 3] = region[i]
			all_min = minf(all_min, mp.y)
			all_max = maxf(all_max, mp.y)
			if int(region[i]) == REGION.head:
				head_sum += mp
				head_n += 1
				head_min = minf(head_min, mp.y)
				head_max = maxf(head_max, mp.y)
			if int(region[i]) == REGION.thigh:
				belt_y = maxf(belt_y, mp.y)
		var out := []
		out.resize(Mesh.ARRAY_MAX)
		out[Mesh.ARRAY_VERTEX] = pos
		out[Mesh.ARRAY_NORMAL] = nor
		out[Mesh.ARRAY_BONES] = bones
		out[Mesh.ARRAY_WEIGHTS] = weights
		out[Mesh.ARRAY_INDEX] = idx
		out[Mesh.ARRAY_CUSTOM0] = custom
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out, [], {}, Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
		# Stil „toon“: Rumpf auf die Cartoon-Fläche (Modellraum = Meshraum, siehe mesh_to_model)
		for bust: bool in [false, true]:
			var tpos := _toon_torso(pos, bones, weights, mesh_to_model, bust)
			var tcustom := custom.duplicate()
			for i in n:
				var mp := mesh_to_model * tpos[i]
				tcustom[i * 4] = mp.x
				tcustom[i * 4 + 1] = mp.y
				tcustom[i * 4 + 2] = mp.z
			out[Mesh.ARRAY_VERTEX] = tpos
			out[Mesh.ARRAY_NORMAL] = _smooth_normals(tpos, idx, nor)
			out[Mesh.ARRAY_CUSTOM0] = tcustom
			(toon_mesh_w if bust else toon_mesh).add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out, [], {}, Mesh.ARRAY_CUSTOM_RGBA_FLOAT << Mesh.ARRAY_FORMAT_CUSTOM0_SHIFT)
	head_center = head_sum / maxf(1.0, float(head_n))
	head_height = head_max - head_min
	height = all_max - all_min
	root.free()
	ok = true


static func _to_root(n: Node3D, root: Node3D) -> Transform3D:
	var t := Transform3D()
	var c: Node = n
	while c != null and c != root:
		t = (c as Node3D).transform * t
		c = c.get_parent()
	return t


func _region_of_bone(bone: String, y: float, hips_y: float) -> int:
	var n := bone.replace("DEF-", "").replace(".", "")
	if n.begins_with("head"):
		return REGION.head
	if n.begins_with("neck"):
		return REGION.skin
	if n.begins_with("hand") or n.begins_with("f_") or n.begins_with("thumb"):
		return REGION.hand
	if n.begins_with("upper_arm"):
		return REGION.upper
	if n.begins_with("forearm"):
		return REGION.lower
	if n.begins_with("thigh"):
		return REGION.thigh
	if n.begins_with("shin"):
		return REGION.shin
	if n.begins_with("foot") or n.begins_with("toe"):
		return REGION.shoe
	if n == "hips":
		return REGION.belly if y > hips_y + 0.06 else REGION.thigh
	if n == "spine001":
		return REGION.belly
	return REGION.top


## Radialer Faktor je Knochen (t = 0 Ansatz … 1 Ende) – wie slimShape im Hauptspiel
func _slim_rule(name: String, t: float) -> Vector2:
	var n := name.replace(".", "")
	if n.begins_with("DEF-upper_arm"):
		var f := 0.7 + 0.16 * clampf((t - 0.05) / 0.6, 0.0, 1.0)
		return Vector2(f, f)
	if n.begins_with("DEF-shoulder"):
		var f2 := 0.86 - 0.1 * clampf((t - 0.35) / 0.65, 0.0, 1.0)
		return Vector2(f2, f2)
	if n.begins_with("DEF-forearm"):
		return Vector2(0.9, 0.9)
	if n.begins_with("DEF-thigh"):
		return Vector2(0.95, 0.95)
	if n.begins_with("DEF-shin"):
		return Vector2(0.92, 0.92)
	if n == "DEF-spine003":
		return Vector2(0.93, 0.97)
	if n == "DEF-spine002":
		return Vector2(0.96, 0.98)
	return Vector2(-1, -1)


func _slim(pos: PackedVector3Array, bones: PackedInt32Array, weights: PackedFloat32Array, sk: Skeleton3D) -> void:
	var nb := skin.get_bind_count()
	var binds: Array[Transform3D] = []
	var inv: Array[Transform3D] = []
	var names: Array[String] = []
	var lens := PackedFloat32Array()
	for b in nb:
		binds.append(skin.get_bind_pose(b))
		inv.append(skin.get_bind_pose(b).affine_inverse())
		var bname := String(skin.get_bind_name(b))
		names.append(bname)
		var bi := sk.find_bone(bname)
		var l := 0.2
		if bi >= 0:
			var ch := sk.get_bone_children(bi)
			if ch.size() > 0:
				l = maxf(0.01, sk.get_bone_rest(ch[0]).origin.length())
		lens.append(l)
	for i in pos.size():
		var v := pos[i]
		var acc := Vector3.ZERO
		var wsum := 0.0
		for k in 4:
			var w := weights[i * 4 + k]
			if w <= 0.0:
				continue
			var bi2 := bones[i * 4 + k]
			if bi2 >= nb:
				continue
			var q := binds[bi2] * v
			var f := _slim_rule(names[bi2], q.y / lens[bi2])
			if f.x < 0.0:
				continue
			var tmp := inv[bi2] * Vector3(q.x * f.x, q.y, q.z * f.y) - v
			acc += tmp * w
			wsum += w
		if wsum > 0.0:
			pos[i] = v + acc


## Cartoon-Rumpf: Eckpunkte, die am Rumpf hängen (Becken, Wirbelsäule, Schultern innerhalb der Rumpfbreite), entlang des Strahls aus der Rumpfmitte auf
## die Superellipse der Outfit.TOON_*-Profile ziehen. Anteil = Gewicht der Rumpfknochen, oben (Hals) und unten
## (Schritt) ausgeblendet – Muskeln, Rippen und Bauchfalten verschwinden, Arme, Hals und Beine bleiben.
func _toon_torso(pos: PackedVector3Array, bones: PackedInt32Array, weights: PackedFloat32Array, to_model: Transform3D, bust := false) -> PackedVector3Array:
	var out := pos.duplicate()
	var torso := {}
	for b in skin.get_bind_count():
		if String(skin.get_bind_name(b)) in ["DEF-hips", "DEF-spine.001", "DEF-spine.002", "DEF-spine.003", "DEF-shoulder.L", "DEF-shoulder.R"]:
			torso[b] = true
	var from_model := to_model.affine_inverse()
	var e := Outfit.TOON_EXP
	for i in pos.size():
		var wt := 0.0
		for k in 4:
			if torso.has(bones[i * 4 + k]):
				wt += weights[i * 4 + k]
		var p := to_model * pos[i]
		var y := p.y
		var s := smoothstep(0.15, 0.6, wt) * smoothstep(0.95, 1.01, y) * (1.0 - smoothstep(1.43, 1.51, y))
		if s <= 0.0:
			continue
		var zf := Outfit.table_front(y, true)
		var zb := Outfit.table_back(y, true)
		var zc := (zf + zb) * 0.5
		var hd := (zf - zb) * 0.5
		var hw := Outfit.table_half_w(y, true)
		var u := p.x / hw
		var v := (p.z - zc) / hd
		# außerhalb der Rumpfbreite (Schulterkugel, Achsel) bleibt die Form
		s *= 1.0 - smoothstep(0.92, 1.12, absf(u))
		if s <= 0.0:
			continue
		var m := pow(absf(u), e) + pow(absf(v), e)
		if m < 1e-6:
			continue
		var r := pow(m, -1.0 / e)
		var tgt := Vector3(u * r * hw, y, zc + v * r * hd)
		if bust and v > 0.0:
			tgt.z = Outfit.bust_front(tgt.x, y, tgt.z)
		out[i] = from_model * p.lerp(tgt, s)
	return out


static func _key(p: Vector3) -> Vector3i:
	return Vector3i(roundi(p.x * 2000.0), roundi(p.y * 2000.0), roundi(p.z * 2000.0))


## Taubin-Glättung in der Ruhelage; offene Segmentränder, Kopf, Hände und Schuhe bleiben fest
func _relax(pos: PackedVector3Array, idx: PackedInt32Array, region: PackedFloat32Array) -> void:
	var weld := {}
	var group := PackedInt32Array()
	group.resize(pos.size())
	var reps := PackedInt32Array()
	for i in pos.size():
		var k := _key(pos[i])
		if not weld.has(k):
			weld[k] = reps.size()
			reps.append(i)
		group[i] = weld[k]
	var n := reps.size()
	var nb: Array[Dictionary] = []
	nb.resize(n)
	for g in n:
		nb[g] = {}
	var edges := {}
	for t in range(0, idx.size(), 3):
		var tri := [group[idx[t]], group[idx[t + 1]], group[idx[t + 2]]]
		for e in 3:
			var a: int = tri[e]
			var b: int = tri[(e + 1) % 3]
			nb[a][b] = true
			nb[b][a] = true
			var ek := a * n + b if a < b else b * n + a
			edges[ek] = int(edges.get(ek, 0)) + 1
	var fixed := PackedByteArray()
	fixed.resize(n)
	for ek: int in edges:
		if int(edges[ek]) == 1:
			fixed[ek / n] = 1
			fixed[ek % n] = 1
	var p := PackedVector3Array()
	p.resize(n)
	for g in n:
		var i := reps[g]
		p[g] = pos[i]
		var r := int(region[i])
		if r == REGION.head or r == REGION.shoe or r == REGION.hand:
			fixed[g] = 1
	var lists: Array[PackedInt32Array] = []
	lists.resize(n)
	for g in n:
		lists[g] = PackedInt32Array(nb[g].keys())
	var tmp := PackedVector3Array()
	tmp.resize(n)
	for it in 6:
		for lam: float in [0.5, -0.53]:
			for g in n:
				var s := lists[g]
				if fixed[g] == 1 or s.is_empty():
					tmp[g] = p[g]
					continue
				var c := Vector3.ZERO
				for o in s:
					c += p[o]
				c /= float(s.size())
				tmp[g] = p[g] + (c - p[g]) * lam
			p = tmp.duplicate()
	for i in pos.size():
		pos[i] = p[group[i]]


## Normalen neu (flächengewichtet) und über gleiche Positionen gemittelt – Kleidung wie durchgehender Stoff
func _smooth_normals(pos: PackedVector3Array, idx: PackedInt32Array, old: PackedVector3Array) -> PackedVector3Array:
	var nor := PackedVector3Array()
	nor.resize(pos.size())
	for t in range(0, idx.size(), 3):
		var a := idx[t]
		var b := idx[t + 1]
		var c := idx[t + 2]
		var fn := (pos[b] - pos[a]).cross(pos[c] - pos[a])
		nor[a] += fn
		nor[b] += fn
		nor[c] += fn
	# Ausrichtung wie die Originalnormalen (Umlaufsinn des Imports)
	var agree := 0.0
	for i in mini(pos.size(), old.size()):
		agree += nor[i].dot(old[i])
	var sgn := 1.0 if agree >= 0.0 else -1.0
	var acc := {}
	for i in pos.size():
		var k := _key(pos[i])
		acc[k] = (acc.get(k, Vector3.ZERO) as Vector3) + nor[i].normalized()
	for i in pos.size():
		nor[i] = ((acc[_key(pos[i])] as Vector3).normalized()) * sgn
	return nor

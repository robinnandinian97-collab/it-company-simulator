class_name CompanyInterior
extends RefCounted
## Einrichtung des Stammgebäudes aus dem Hauptspiel (G4 – GRAPHICS_UPGRADE.md): Modell und Begleitdaten erzeugt der
## DEV-Befehl `export-innenraum` des Hauptspiels (src/dev/exportInterior.ts) – exakt 1:1 dieselbe Einrichtung
## (Empfang, Netzwerk-Labor, Serverraum, Flur, Büro, Werkstatt).
##  - Modell: assets/models/firmengebaeude.glb – beim Laden je Material zu einem Mesh zusammengefasst
##    (aus ~2.500 Einzelteilen werden wenige Draw Calls, wie der Baukasten WorldKit)
##  - Raumlichter, Kollisionsflächen der Möbel: data/firmengebaeude.json
## Fehlt das Modell, baut WorldBuilder die bisherige vereinfachte Einrichtung (interior.gd) – kein leeres Gebäude.

const MODEL := "res://assets/models/firmengebaeude.glb"
const META := "res://data/firmengebaeude.json"
## Höhe der Möbel-Kollision (Hauptspiel: 2D-Flächen; hier Quader bis über Augenhöhe)
const COLLIDER_H := 2.0
## Umrechnung der Lichtstärke Three.js (Candela, Abfall 1,6) → Godot-Energie (am Bild abgeglichen, siehe Doku G4)
const LIGHT_SCALE := 0.11
## Sonnenschatten der Einrichtung (Vergleich: Startparameter --interior-shadows)
var cast_sun_shadows := "--interior-shadows" in OS.get_cmdline_user_args()

var stats := {"parts": 0, "meshes": 0, "surfaces": 0, "lights": 0, "colliders": 0}


static func available() -> bool:
	return ResourceLoader.exists(MODEL) and FileAccess.file_exists(META)


## Einrichtung unter `parent` aufbauen; Kollision an `body` (StaticBody3D der Welt)
func build(parent: Node3D, body: StaticBody3D) -> Node3D:
	var root := Node3D.new()
	root.name = "Einrichtung"
	parent.add_child(root)
	var meta: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(META))
	var scene := (load(MODEL) as PackedScene).instantiate() as Node3D
	root.add_child(scene)
	_merge(scene, root)
	scene.queue_free()
	for l in meta.get("lights", []):
		var o := OmniLight3D.new()
		o.position = Vector3(l.x, l.y, l.z)
		o.light_color = Color(str(l.color))
		o.light_energy = float(l.intensity) * LIGHT_SCALE
		o.omni_range = float(l.distance)
		o.omni_attenuation = float(l.decay)
		o.shadow_enabled = false
		o.distance_fade_enabled = true
		o.distance_fade_begin = 30.0
		o.distance_fade_length = 5.0
		root.add_child(o)
		stats.lights += 1
	for k in meta.get("colliders", []):
		var cs := CollisionShape3D.new()
		var bs := BoxShape3D.new()
		bs.size = Vector3(float(k.maxX) - float(k.minX), COLLIDER_H, float(k.maxZ) - float(k.minZ))
		cs.shape = bs
		cs.position = Vector3((float(k.minX) + float(k.maxX)) / 2.0, COLLIDER_H / 2.0, (float(k.minZ) + float(k.maxZ)) / 2.0)
		body.add_child(cs)
		stats.colliders += 1
	return root


## Alle Meshes des Modells je Material (und Vertexformat) zu je einem statischen Mesh zusammenfassen
func _merge(scene: Node3D, out: Node3D) -> void:
	var buckets := {}
	for n in scene.find_children("*", "MeshInstance3D", true, false):
		var mi := n as MeshInstance3D
		if mi.mesh == null or not mi.is_visible_in_tree():
			continue
		stats.parts += 1
		var xf := mi.global_transform
		var nb := xf.basis.inverse().transposed()
		for s in mi.mesh.get_surface_count():
			if mi.mesh.surface_get_primitive_type(s) != Mesh.PRIMITIVE_TRIANGLES:
				continue
			var arr := mi.mesh.surface_get_arrays(s)
			var mat := mi.get_active_material(s)
			var has_uv: bool = arr[Mesh.ARRAY_TEX_UV] != null
			var has_col: bool = arr[Mesh.ARRAY_COLOR] != null
			var key := "%d|%s|%s" % [mat.get_instance_id() if mat else 0, has_uv, has_col]
			if not buckets.has(key):
				buckets[key] = {"mat": mat, "v": PackedVector3Array(), "n": PackedVector3Array(), "uv": PackedVector2Array(), "c": PackedColorArray(), "i": PackedInt32Array(), "uv_on": has_uv, "c_on": has_col}
			var b: Dictionary = buckets[key]
			var base: int = (b.v as PackedVector3Array).size()
			var verts: PackedVector3Array = arr[Mesh.ARRAY_VERTEX]
			var norms: PackedVector3Array = arr[Mesh.ARRAY_NORMAL] if arr[Mesh.ARRAY_NORMAL] != null else PackedVector3Array()
			# ganze Arrays auf einmal transformieren (native Schleife statt GDScript je Vertex)
			b.v.append_array(xf * verts)
			if norms.size() == verts.size():
				b.n.append_array(Transform3D(nb, Vector3.ZERO) * norms)
			else:
				var up := PackedVector3Array()
				up.resize(verts.size())
				up.fill(Vector3.UP)
				b.n.append_array(up)
			if has_uv:
				b.uv.append_array(arr[Mesh.ARRAY_TEX_UV])
			if has_col:
				b.c.append_array(arr[Mesh.ARRAY_COLOR])
			var idx: PackedInt32Array = arr[Mesh.ARRAY_INDEX] if arr[Mesh.ARRAY_INDEX] != null else PackedInt32Array(range(verts.size()))
			# Spiegelung im Transform (negative Determinante) dreht die Dreiecksreihenfolge um
			var flip := xf.basis.determinant() < 0.0
			for t in range(0, idx.size(), 3):
				if flip:
					b.i.append_array([base + idx[t], base + idx[t + 2], base + idx[t + 1]])
				else:
					b.i.append_array([base + idx[t], base + idx[t + 1], base + idx[t + 2]])
	for key in buckets.keys():
		var b: Dictionary = buckets[key]
		var arrays := []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = b.v
		arrays[Mesh.ARRAY_NORMAL] = b.n
		arrays[Mesh.ARRAY_INDEX] = b.i
		if b.uv_on:
			arrays[Mesh.ARRAY_TEX_UV] = b.uv
		if b.c_on:
			arrays[Mesh.ARRAY_COLOR] = b.c
		var mesh := ArrayMesh.new()
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		if b.mat:
			mesh.surface_set_material(0, b.mat)
		var mi := MeshInstance3D.new()
		mi.name = "einrichtung_%d" % stats.meshes
		mi.mesh = mesh
		# Innenräume werden von den Raumlichtern (ohne Schatten) beleuchtet, Kontaktschatten liefert SSAO – die
		# Einrichtung wirft keinen Sonnenschatten (spart die 2–4 Schattenkaskaden je Mesh, siehe Messung G4)
		mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if not cast_sun_shadows else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		out.add_child(mi)
		stats.meshes += 1
		stats.surfaces += 1

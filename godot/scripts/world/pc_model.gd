class_name PcModel
extends Node3D
## G12 · PC im Aufbau (wie buildPcModel im Hauptspiel): Teileliste aus dem Kern (core.pcModel, core/pcModelView.ts) –
## Quader, Zylinder und Ringe mit Lage und Materialname. Ursprung = Unterseite Mitte, offene Seite = +X, Front = +Z.
## Genutzt am Montageplatz in der Werkstatt und als drehbare Vorschau im Montage-Fenster.

## Materialname → [Farbe, Rauheit, Metall, Leuchten]
const MATS := {
	"aluminum": [Color("cdd1d6"), 0.28, 0.92, 0.0],
	"copper": [Color("b87333"), 0.3, 1.0, 0.0],
	"metalDark": [Color("30353d"), 0.42, 0.7, 0.0],
	"metalLight": [Color("b9bec6"), 0.32, 0.9, 0.0],
	"pcb": [Color("1d4d33"), 0.55, 0.0, 0.0],
	"pcbDark": [Color("151a1f"), 0.55, 0.0, 0.0],
	"plasticBlack": [Color("16181b"), 0.5, 0.0, 0.0],
	"plasticGrey": [Color("5d636c"), 0.55, 0.0, 0.0],
	"steelGrey": [Color("6c737d"), 0.45, 0.65, 0.0],
	"rubber": [Color("111214"), 0.9, 0.0, 0.0],
	"blueAccent": [Color("2f6fd6"), 0.4, 0.2, 0.0],
	"rgbGlow": [Color("1a2a55"), 0.4, 0.0, 1.8],
	"ledBlue": [Color("3b8cff"), 0.4, 0.0, 2.0],
}
const GLOW := {"rgbGlow": Color("4f7dff"), "ledBlue": Color("3b8cff")}

static var _mat_cache := {}

var key := ""
var part_count := 0


static func material(n: String) -> StandardMaterial3D:
	if _mat_cache.has(n):
		return _mat_cache[n]
	var d: Array = MATS.get(n, MATS.plasticGrey)
	var m := StandardMaterial3D.new()
	m.albedo_color = d[0]
	m.roughness = d[1]
	m.metallic = d[2]
	if float(d[3]) > 0.0:
		m.emission_enabled = true
		m.emission = GLOW.get(n, d[0])
		m.emission_energy_multiplier = float(d[3])
	_mat_cache[n] = m
	return m


## Modell aus dem Ergebnis von core.pcModel aufbauen ({key, parts}); gleicher Schlüssel → nichts zu tun
func build(data: Dictionary) -> void:
	var k := str(data.get("key", ""))
	if k == key:
		return
	key = k
	for c in get_children():
		c.queue_free()
	part_count = 0
	for p: Dictionary in data.get("parts", []):
		var s: Array = p.get("s", [])
		var mesh: Mesh
		match str(p.get("g", "box")):
			"cyl":
				var cm := CylinderMesh.new()
				cm.top_radius = float(s[0])
				cm.bottom_radius = float(s[1])
				cm.height = float(s[2])
				cm.radial_segments = 16
				cm.rings = 1
				mesh = cm
			"torus":
				var tm := TorusMesh.new()
				tm.inner_radius = float(s[0]) - float(s[1])
				tm.outer_radius = float(s[0]) + float(s[1])
				tm.rings = 24
				tm.ring_segments = 8
				mesh = tm
			_:
				var bm := BoxMesh.new()
				bm.size = Vector3(float(s[0]), float(s[1]), float(s[2]))
				mesh = bm
		var mi := MeshInstance3D.new()
		mi.mesh = mesh
		mi.material_override = material(str(p.get("m", "plasticGrey")))
		var t: Array = p.get("t", [])
		if t.size() == 12:
			mi.transform = Transform3D(Basis(Vector3(t[0], t[1], t[2]), Vector3(t[3], t[4], t[5]), Vector3(t[6], t[7], t[8])), Vector3(t[9], t[10], t[11]))
		if mesh is TorusMesh:
			# three.js-Ring liegt in der XY-Ebene (Achse Z), Godots TorusMesh in XZ (Achse Y)
			mi.transform = mi.transform * Transform3D(Basis(Vector3.RIGHT, PI / 2.0), Vector3.ZERO)
		add_child(mi)
		part_count += 1

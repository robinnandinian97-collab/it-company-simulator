class_name TreeFactory
extends RefCounted
## Prozedurale Bäume (G6a): Stamm mit Wurzelanlauf und Rinde, verzweigte Äste (bis 3 Ordnungen), Blattkarten aus dem
## Atlas an den Zweigenden. Je Art mehrere Varianten (eigener Zufallssamen), je Variante drei LOD-Stufen aus demselben
## Gerüst:
##   LOD 0  alle Äste und Zweige, alle Blattkarten            (Nahbereich)
##   LOD 1  ohne feinste Zweige, halb so viele, größere Karten (Mittelbereich)
##   LOD 2  Stamm + Hauptäste, wenige große Karten             (Ferne, als MultiMesh)
## Höhen in Metern bei Maßstab 1 (Weltdaten: Maßstab s je Baum).

const SPECIES := {
	# leader: durchgehender Mitteltrieb; spread: Winkel der Hauptäste zur Senkrechten; crown: Astlänge rel. Höhe
	"linde": {"name": "Linde", "height": 11.0, "radius": 0.24, "clear": 0.3, "main": 7, "sub": 4, "spread": 0.95, "crown": 0.36, "up": 0.35, "droop": 0.1, "leader": true, "cell": VegTextures.BROAD, "card": 1.05, "cards": 300, "tint": Color(0.82, 0.93, 0.66), "bark": "brown"},
	"ahorn": {"name": "Ahorn", "height": 10.0, "radius": 0.23, "clear": 0.28, "main": 6, "sub": 4, "spread": 1.05, "crown": 0.42, "up": 0.3, "droop": 0.05, "leader": false, "cell": VegTextures.BROAD, "card": 1.15, "cards": 290, "tint": Color(0.92, 1.0, 0.66), "bark": "brown"},
	"kastanie": {"name": "Kastanie", "height": 12.0, "radius": 0.32, "clear": 0.24, "main": 7, "sub": 4, "spread": 1.15, "crown": 0.44, "up": 0.25, "droop": 0.18, "leader": false, "cell": VegTextures.BROAD, "card": 1.3, "cards": 340, "tint": Color(0.7, 0.85, 0.55), "bark": "brown"},
	"birke": {"name": "Birke", "height": 12.0, "radius": 0.16, "clear": 0.32, "main": 8, "sub": 3, "spread": 0.6, "crown": 0.26, "up": 0.45, "droop": 0.75, "leader": true, "cell": VegTextures.SMALL, "card": 0.85, "cards": 240, "tint": Color(0.98, 1.0, 0.72), "bark": "birch"},
	"jung": {"name": "junger Straßenbaum", "height": 7.0, "radius": 0.1, "clear": 0.4, "main": 6, "sub": 3, "spread": 0.55, "crown": 0.26, "up": 0.5, "droop": 0.0, "leader": true, "cell": VegTextures.BROAD, "card": 0.8, "cards": 150, "tint": Color(0.86, 0.98, 0.64), "bark": "brown"},
	"fichte": {"name": "Fichte", "height": 13.0, "radius": 0.22, "conifer": true, "cell": VegTextures.NEEDLE, "card": 1.0, "tint": Color(0.62, 0.78, 0.58), "bark": "brown"},
}
const VARIANTS := 3
const LOD_COUNT := 3

## LOD-Stufe: höchste Astordnung, Seiten je Ordnung, jede k-te Blattkarte, Kartengröße
const LODS := [
	{"depth": 3, "sides": [9, 6, 4, 3], "every": 1, "scale": 1.0},
	{"depth": 2, "sides": [6, 4, 3, 3], "every": 2, "scale": 1.42},
	{"depth": 1, "sides": [5, 3, 3, 3], "every": 5, "scale": 2.25},
]

var leaf_material: Material
var bark_materials := {}   # "brown"/"birch" → Material
var stats := {"meshes": 0, "triangles_lod0": 0}


## Mesh einer Art/Variante/LOD-Stufe (zwei Oberflächen: Rinde, Laub)
func make(species: String, variant: int, lod: int) -> ArrayMesh:
	var sp: Dictionary = SPECIES[species]
	var sk := _skeleton(species, variant)
	var cfg: Dictionary = LODS[lod]
	var bark := VegMesh.new()
	var leaves := VegMesh.new()
	var top_y: float = sk.height
	for br in sk.branches:
		var depth: int = br.depth
		if depth > int(cfg.depth):
			continue
		var sides: int = (cfg.sides as Array)[mini(depth, 3)]
		var ya: float = (br.a as Vector3).y
		var yb: float = (br.b as Vector3).y
		# Verdeckung: Stammfuß dunkler, Äste im Kroneninneren etwas dunkler
		var ao_a := clampf(0.55 + ya / maxf(top_y, 1.0) * 0.6, 0.55, 1.0)
		var ao_b := clampf(0.55 + yb / maxf(top_y, 1.0) * 0.6, 0.55, 1.0)
		bark.tube(br.a, br.b, br.ra, br.rb, sides, br.v0, Color(ao_a, 0, 0), Color(ao_b, 0, 0))
	var every: int = cfg.every
	var scale: float = cfg.scale
	var cards: Array = sk.cards
	var center: Vector3 = sk.crown_center
	var crown_r: float = sk.crown_radius
	var rect := VegTextures.cell_rect(int(sp.cell))
	var k := 0
	for cd in cards:
		k += 1
		if (k - 1) % every != 0:
			continue
		_add_card(leaves, cd, scale, rect, center, crown_r)
	stats.meshes += 1
	if lod == 0:
		stats.triangles_lod0 = maxi(int(stats.triangles_lod0), bark.triangles() + leaves.triangles())
	return VegMesh.build([[bark, bark_materials.get(str(sp.bark), bark_materials.get("brown"))], [leaves, leaf_material]])


func _add_card(m: VegMesh, cd: Dictionary, scale: float, rect: Rect2, center: Vector3, crown_r: float) -> void:
	var size: float = float(cd.size) * scale
	var up: Vector3 = (cd.up as Vector3) * size
	var right: Vector3 = (cd.right as Vector3) * size * 0.5
	var base: Vector3 = cd.base
	# Ansatz etwas in den Zweig zurück, damit größere Karten (LOD 1/2) nicht weiter abstehen
	base -= up * 0.12 * (scale - 1.0)
	var corners := [base - right, base + right, base + right + up, base - right + up]
	var normals := []
	var card_n: Vector3 = cd.normal
	for p: Vector3 in corners:
		var radial := (p - center)
		radial.y *= 1.3
		normals.append((radial.normalized() * 0.75 + card_n * 0.15 + Vector3.UP * 0.25).normalized())
	var dist := ((base + up * 0.5) - center).length() / maxf(crown_r, 0.5)
	var ao := clampf(0.38 + 0.62 * pow(clampf(dist, 0.0, 1.0), 1.3), 0.3, 1.0)
	var phase: float = cd.phase
	m.card(base, up, right, rect, normals, Color(ao * 0.92, 0.55, phase), Color(ao, 1.0, phase))


## ---------------------------------------------------------------- Gerüst
func _skeleton(species: String, variant: int) -> Dictionary:
	var sp: Dictionary = SPECIES[species]
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(species) + variant * 7919
	var out := {"branches": [], "tips": [], "cards": [], "height": float(sp.height)}
	if sp.get("conifer", false):
		_conifer(sp, rng, out)
	else:
		_broadleaf(sp, rng, out)
	# Kronenmittelpunkt und -radius aus den Blattkarten (für Normalen und Verdeckung)
	var center := Vector3.ZERO
	for cd in out.cards:
		center += cd.base
	center /= maxf(1.0, float(out.cards.size()))
	var r := 0.0
	for cd in out.cards:
		r = maxf(r, ((cd.base as Vector3) - center).length())
	out.crown_center = center
	out.crown_radius = r
	return out


func _branch(out: Dictionary, a: Vector3, b: Vector3, ra: float, rb: float, depth: int, v0: float) -> float:
	(out.branches as Array).append({"a": a, "b": b, "ra": ra, "rb": rb, "depth": depth, "v0": v0})
	return v0 + (b - a).length()


func _rand_dir(rng: RandomNumberGenerator) -> Vector3:
	return Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()


func _broadleaf(sp: Dictionary, rng: RandomNumberGenerator, out: Dictionary) -> void:
	var height: float = sp.height
	var radius: float = sp.radius
	var leader: bool = sp.leader
	var trunk_len := height * (0.82 if leader else 0.5)
	# Stamm: leicht geneigt, 5 Abschnitte, Wurzelanlauf
	var lean := Vector3(rng.randf_range(-0.05, 0.05), 1.0, rng.randf_range(-0.05, 0.05)).normalized()
	var pts: Array[Vector3] = [Vector3.ZERO]
	var radii: Array[float] = [radius * 1.45]
	var dir := lean
	var segs := 5
	for i in segs:
		dir = (dir + Vector3(rng.randf_range(-0.06, 0.06), 0.0, rng.randf_range(-0.06, 0.06))).normalized()
		pts.append(pts[i] + dir * trunk_len / segs)
		var t := float(i + 1) / segs
		radii.append(radius * lerpf(1.0, 0.35 if leader else 0.62, t))
	radii[1] = radius * 1.02
	var vv := 0.0
	for i in segs:
		vv = _branch(out, pts[i], pts[i + 1], radii[i], radii[i + 1], 0, vv)
	# Hauptäste am oberen Stammteil, im Goldenen Winkel versetzt
	var mains: int = sp.main
	var az := rng.randf() * TAU
	for m in mains:
		var t := lerpf(float(sp.clear) / (0.82 if leader else 0.5), 1.0, (float(m) + rng.randf_range(0.0, 0.6)) / float(mains))
		t = clampf(t, 0.2, 1.0)
		var seg_f := t * segs
		var si := mini(int(seg_f), segs - 1)
		var start := pts[si].lerp(pts[si + 1], seg_f - si)
		var r_here := lerpf(radii[si], radii[si + 1], seg_f - si)
		az += 2.39996 + rng.randf_range(-0.3, 0.3)
		var spread: float = float(sp.spread) * (1.0 if not leader else lerpf(1.25, 0.55, t)) + rng.randf_range(-0.15, 0.15)
		var d := Vector3(sin(spread) * cos(az), cos(spread), sin(spread) * sin(az)).normalized()
		var length: float = height * float(sp.crown) * (lerpf(1.15, 0.6, t) if leader else rng.randf_range(0.85, 1.1))
		_grow(out, sp, rng, start, d, length, minf(r_here * 0.75, radius * 0.6), 1)
	if leader:
		# Spitze des Mitteltriebs belaubt
		_grow(out, sp, rng, pts[segs], lean, height * 0.16, radii[segs], 2)


func _grow(out: Dictionary, sp: Dictionary, rng: RandomNumberGenerator, p: Vector3, d: Vector3, length: float, r: float, depth: int) -> void:
	var segs := 3
	var cur := p
	var dd := d
	var points: Array[Vector3] = []
	var dirs: Array[Vector3] = []
	var vv := 0.0
	var up_bias: float = sp.up
	var droop: float = sp.droop
	for i in segs:
		var bend := Vector3.UP * up_bias * 0.25 - Vector3.UP * droop * 0.35 * float(i + 1) / segs * (1.0 if depth >= 2 else 0.5)
		dd = (dd + _rand_dir(rng) * 0.22 + bend).normalized()
		var nxt := cur + dd * length / segs
		var r0 := r * (1.0 - 0.55 * float(i) / segs)
		var r1 := r * (1.0 - 0.55 * float(i + 1) / segs)
		vv = _branch(out, cur, nxt, maxf(r0, 0.012), maxf(r1, 0.01), depth, vv)
		cur = nxt
		points.append(cur)
		dirs.append(dd)
	if depth < 3:
		var kids: int = int(sp.sub) if depth == 1 else 3
		for k in kids:
			var t := rng.randf_range(0.3, 1.0)
			var pi := clampi(int(t * segs), 0, segs - 1)
			var seg_a := p if pi == 0 else points[pi - 1]
			var start := seg_a.lerp(points[pi], rng.randf())
			var axis := dirs[pi].cross(_rand_dir(rng)).normalized()
			var nd := dirs[pi].rotated(axis, rng.randf_range(0.55, 0.95))
			_grow(out, sp, rng, start, nd, length * rng.randf_range(0.5, 0.68), r * 0.55, depth + 1)
		# Ende jedes Astes der 2. Ordnung ebenfalls belauben (dichte Krone)
		if depth == 2:
			_leaf_cards(out, sp, rng, points, dirs, 2)
	else:
		_leaf_cards(out, sp, rng, points, dirs, 5)


func _leaf_cards(out: Dictionary, sp: Dictionary, rng: RandomNumberGenerator, points: Array[Vector3], dirs: Array[Vector3], count: int) -> void:
	var size: float = sp.card
	for i in count:
		var pi := clampi(points.size() - 1 - (i % points.size()), 0, points.size() - 1)
		var p := points[pi] + _rand_dir(rng) * size * 0.35
		var up := (dirs[pi] * 0.55 + _rand_dir(rng) * 0.6 + Vector3.UP * 0.25).normalized()
		var right := up.cross(_rand_dir(rng)).normalized()
		var normal := right.cross(up).normalized()
		(out.cards as Array).append({"base": p, "up": up, "right": right, "normal": normal, "size": size * rng.randf_range(0.8, 1.2), "phase": rng.randf()})


func _conifer(sp: Dictionary, rng: RandomNumberGenerator, out: Dictionary) -> void:
	var height: float = sp.height
	var radius: float = sp.radius
	var segs := 6
	var vv := 0.0
	for i in segs:
		var y0 := height * float(i) / segs
		var y1 := height * float(i + 1) / segs
		var r0 := radius * (1.0 - 0.95 * float(i) / segs) * (1.35 if i == 0 else 1.0)
		var r1 := radius * (1.0 - 0.95 * float(i + 1) / segs)
		vv = _branch(out, Vector3(0, y0, 0), Vector3(0, y1, 0), r0, maxf(r1, 0.015), 0, vv)
	var size: float = sp.card
	var y := height * 0.16
	var az := rng.randf() * TAU
	while y < height * 0.97:
		var rel := y / height
		var n := 5 + rng.randi() % 2
		for k in n:
			az += TAU / n + rng.randf_range(-0.25, 0.25)
			var length := (1.0 - rel) * height * 0.33 + 0.35
			var d := Vector3(cos(az), -0.18 + 0.38 * rel + rng.randf_range(-0.05, 0.05), sin(az)).normalized()
			var a := Vector3(0, y, 0)
			var b := a + d * length
			# leicht durchhängend
			var mid := a.lerp(b, 0.5) + Vector3.DOWN * length * 0.06
			_branch(out, a, mid, radius * 0.18 * (1.0 - rel) + 0.015, radius * 0.1 * (1.0 - rel) + 0.01, 1, 0.0)
			_branch(out, mid, b, radius * 0.1 * (1.0 - rel) + 0.01, 0.008, 1, 0.0)
			# Nadelzweige entlang des Astes, Karten fast waagerecht, nach außen zeigend
			var cards := int(length * 2.6) + 1
			for c in cards:
				var t := (float(c) + 0.5) / cards
				var p := a.lerp(b, t) + Vector3.DOWN * length * 0.06 * sin(PI * t)
				var horiz := Vector3(d.x, 0.0, d.z).normalized()
				var up := (horiz + Vector3(0, rng.randf_range(-0.25, 0.15), 0) + _rand_dir(rng) * 0.15).normalized()
				var side := up.cross(Vector3.UP).normalized()
				var tilt := rng.randf_range(-0.6, 0.6)
				var right := side.rotated(up, tilt).normalized()
				var normal := right.cross(up).normalized()
				var csize := size * lerpf(1.1, 0.6, rel) * rng.randf_range(0.85, 1.15)
				(out.cards as Array).append({"base": p - up * csize * 0.25, "up": up, "right": right, "normal": normal, "size": csize, "phase": rng.randf()})
		y += height * 0.045 * rng.randf_range(0.85, 1.2)
	# Spitze
	for k in 4:
		var up := (Vector3.UP + _rand_dir(rng) * 0.3).normalized()
		var right := up.cross(_rand_dir(rng)).normalized()
		(out.cards as Array).append({"base": Vector3(0, height * 0.9, 0), "up": up, "right": right, "normal": right.cross(up).normalized(), "size": size * 0.8, "phase": rng.randf()})

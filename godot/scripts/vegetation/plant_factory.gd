class_name PlantFactory
extends RefCounted
## Prozedurale Pflanzen außer Bäumen (G6a):
##  - Hecken: geschlossener, abgerundeter und unregelmäßiger Laubkörper (Triplanar-Heckenlaub) + Blattkarten, die
##    aus der Oberfläche ragen (Silhouette wie geschnittenes Laub statt Quader). Vier Heckenarten.
##  - Sträucher (Varianten für MultiMesh): Buchskugel, Zierstrauch, Blühstrauch, Ziergras, Farn, Lavendel
##  - Blumenbeete: Mulch, Kanten, Reihen aus Blumen/Stauden (einmalige Geometrie je Beet)
##  - Grasbüschel und Kleinpflanzen-Karten für die mitwandernden Raster (Gras, Wildpflanzen)

const HEDGE_KINDS := {
	"liguster": {"name": "Liguster", "cell": VegTextures.HEDGE, "card": 0.34, "tint": Color(0.8, 0.95, 0.66), "bump": 0.05},
	"hainbuche": {"name": "Hainbuche", "cell": VegTextures.SMALL, "card": 0.38, "tint": Color(0.98, 1.0, 0.7), "bump": 0.06},
	"eibe": {"name": "Eibe", "cell": VegTextures.NEEDLE, "card": 0.36, "tint": Color(0.52, 0.7, 0.48), "bump": 0.03},
	"buchs": {"name": "Buchs", "cell": VegTextures.HEDGE, "card": 0.24, "tint": Color(0.62, 0.8, 0.5), "bump": 0.025},
}
const SHRUB_KINDS := ["kugel", "strauch", "bluehstrauch", "ziergras", "farn", "lavendel"]
const SHRUB_VARIANTS := 3

var leaf_material: Material       # Einzelobjekte (Hecken, Beete)
var core_material: Material
var leaf_mm_material: Material    # MultiMesh (Sträucher)
var core_mm_material: Material
var noise := FastNoiseLite.new()
var stats := {"hedges": 0, "hedge_cards": 0, "beds": 0}


func _init() -> void:
	noise.seed = 1337
	noise.frequency = 1.6
	noise.fractal_octaves = 2


## ---------------------------------------------------------------- Hecken
## Hecke über dem Rechteck (Weltkoordinaten) mit Höhe h. Liefert {core, cards, center} – Meshes lokal zum Mittelpunkt
## am Boden.
func hedge(rect: Rect2, h: float, kind: String, seed: int, card_density := 17.0) -> Dictionary:
	var k: Dictionary = HEDGE_KINDS[kind]
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var center := Vector3(rect.get_center().x, 0.0, rect.get_center().y)
	var half := Vector3(rect.size.x * 0.5, h, rect.size.y * 0.5)
	var round_r := minf(0.16, minf(half.x, half.z) * 0.9)
	var core := VegMesh.new()
	var bump: float = k.bump
	var step := 0.22
	# Seiten (±x, ±z) und Deckfläche als Raster, Punkte auf den abgerundeten Körper projiziert
	var faces := [
		[Vector3.RIGHT, Vector3.FORWARD, Vector3.UP], [Vector3.LEFT, Vector3.BACK, Vector3.UP],
		[Vector3.BACK, Vector3.RIGHT, Vector3.UP], [Vector3.FORWARD, Vector3.LEFT, Vector3.UP],
		[Vector3.UP, Vector3.RIGHT, Vector3.BACK],
	]
	for f in faces:
		var nrm: Vector3 = f[0]
		var ua: Vector3 = f[1]
		var va: Vector3 = f[2]
		var ulen := absf(ua.dot(half * 2.0)) if nrm != Vector3.UP else half.x * 2.0
		var vlen := h if nrm != Vector3.UP else half.z * 2.0
		if nrm == Vector3.UP:
			ulen = half.x * 2.0
		var nu := maxi(2, int(ceil(ulen / step)))
		var nv := maxi(2, int(ceil(vlen / step)))
		var start := core.size()
		for j in nv + 1:
			for i in nu + 1:
				var p := _face_point(nrm, ua, va, half, float(i) / nu, float(j) / nv)
				var sp := _round(p, half, round_r)
				var dir: Vector3 = sp[1]
				var pos: Vector3 = sp[0]
				var wp := center + pos
				var disp := noise.get_noise_3d(wp.x, wp.y, wp.z) * bump
				if nrm == Vector3.UP or dir.y > 0.5:
					disp += noise.get_noise_2d(wp.x * 0.35, wp.z * 0.35) * bump * 1.2
				pos += dir * disp
				var ao := clampf(0.42 + 0.58 * smoothstep(0.0, h, pos.y), 0.4, 1.0)
				core.vert(pos, dir, Vector2.ZERO, Color(ao, 0.0, 0.0))
		for j in nv:
			for i in nu:
				var a := start + j * (nu + 1) + i
				var out := core.n[a]
				core.tri(a, a + 1, a + nu + 2, out)
				core.tri(a, a + nu + 2, a + nu + 1, out)
	# Blattkarten auf der Oberfläche
	var cards := VegMesh.new()
	var rect_uv := VegTextures.cell_rect(int(k.cell))
	var area_side := (half.x * 2.0 + half.z * 2.0) * 2.0 * h
	var area_top := half.x * 2.0 * half.z * 2.0
	var count := int((area_side + area_top * 1.3) * card_density)
	var size: float = k.card
	for c in count:
		var p: Vector3
		var pick := rng.randf() * (area_side + area_top * 1.3)
		if pick < area_top * 1.3:
			p = Vector3(rng.randf_range(-half.x, half.x), h, rng.randf_range(-half.z, half.z))
		else:
			var per := rng.randf() * (half.x * 4.0 + half.z * 4.0)
			var y := h * pow(rng.randf(), 0.8)
			if per < half.x * 2.0:
				p = Vector3(-half.x + per, y, half.z)
			elif per < half.x * 4.0:
				p = Vector3(-half.x + per - half.x * 2.0, y, -half.z)
			elif per < half.x * 4.0 + half.z * 2.0:
				p = Vector3(half.x, y, -half.z + per - half.x * 4.0)
			else:
				p = Vector3(-half.x, y, -half.z + per - half.x * 4.0 - half.z * 2.0)
		var sp := _round(p, half, round_r)
		var dir: Vector3 = sp[1]
		var pos: Vector3 = sp[0]
		var wp := center + pos
		pos += dir * (noise.get_noise_3d(wp.x, wp.y, wp.z) * bump - 0.05)
		var csize := size * rng.randf_range(0.8, 1.25)
		var rnd := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()
		var up := (dir * 0.75 + rnd * 0.55 + Vector3.UP * 0.2).normalized()
		var right := up.cross(rnd).normalized() * csize * 0.5
		if right.length() < 0.01:
			continue
		var nn := (dir * 0.8 + Vector3.UP * 0.2).normalized()
		var ao := clampf(0.5 + 0.5 * smoothstep(0.0, h, pos.y), 0.45, 1.0)
		var phase := rng.randf()
		cards.card(pos - up * csize * 0.3, up * csize, right, rect_uv, [nn, nn, nn, nn], Color(ao * 0.95, 0.12, phase), Color(ao, 0.3, phase))
	stats.hedges += 1
	stats.hedge_cards += count
	return {
		"core": VegMesh.build([[core, core_material]]),
		"cards": VegMesh.build([[cards, leaf_material]]),
		"center": center,
	}


## Punkt auf einer Fläche des Quaders (Mitte unten = Ursprung), u/v in 0..1
func _face_point(nrm: Vector3, ua: Vector3, va: Vector3, half: Vector3, u: float, v: float) -> Vector3:
	if nrm == Vector3.UP:
		return Vector3(lerpf(-half.x, half.x, u), half.y, lerpf(-half.z, half.z, v))
	var p := Vector3(nrm.x * half.x, 0.0, nrm.z * half.z)
	var along := ua.x * half.x + ua.z * half.z
	p += ua * lerpf(-absf(along), absf(along), u)
	p.y = v * half.y
	return p


## Auf den abgerundeten Quader projizieren: [Position, Normale]
func _round(p: Vector3, half: Vector3, r: float) -> Array:
	var inner := Vector3(clampf(p.x, -half.x + r, half.x - r), clampf(p.y, 0.0, half.y - r), clampf(p.z, -half.z + r, half.z - r))
	var d := p - inner
	if d.length() < 0.0001:
		return [p, Vector3.UP]
	var dir := d.normalized()
	return [inner + dir * r, dir]


## ---------------------------------------------------------------- Sträucher (Varianten für MultiMesh)
func shrub(kind: String, variant: int) -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = hash(kind) + variant * 104729
	var core := VegMesh.new()
	var leaves := VegMesh.new()
	match kind:
		"kugel":
			var r := rng.randf_range(0.32, 0.42)
			var c := Vector3(0, r * 0.95, 0)
			_blob(core, c, Vector3(r, r * 0.95, r) * 0.96, rng)
			_scatter(leaves, rng, c, Vector3(r, r * 0.95, r), 90, VegTextures.HEDGE, 0.22, 0.15, 0.0)
		"strauch":
			var n := 3 + rng.randi() % 3
			for i in n:
				var a := rng.randf() * TAU
				var off := Vector3(cos(a), 0, sin(a)) * rng.randf_range(0.15, 0.45)
				var rr := Vector3(rng.randf_range(0.45, 0.7), rng.randf_range(0.5, 0.75), rng.randf_range(0.45, 0.7))
				var c := off + Vector3(0, rr.y * 0.95, 0)
				_blob(core, c, rr * 0.62, rng)
				_scatter(leaves, rng, c, rr, 40, VegTextures.SMALL if variant % 2 == 0 else VegTextures.BROAD, 0.5, 0.3, 0.0)
		"bluehstrauch":
			var rr := Vector3(rng.randf_range(0.5, 0.65), rng.randf_range(0.42, 0.55), rng.randf_range(0.5, 0.65))
			var c := Vector3(0, rr.y * 0.9, 0)
			_blob(core, c, rr * 0.7, rng)
			_scatter(leaves, rng, c, rr, 60, VegTextures.BROAD, 0.42, 0.25, 0.0)
			var flower: int = [VegTextures.FLOWER_WHITE, VegTextures.FLOWER_RED, VegTextures.FLOWER_YELLOW][variant % 3]
			_scatter(leaves, rng, c + Vector3(0, rr.y * 0.25, 0), rr * 0.95, 18, flower, 0.4, 0.3, 0.5)
		"ziergras":
			var n := 9
			var rect := VegTextures.cell_rect(VegTextures.GRASS_TALL)
			var hgt := rng.randf_range(0.8, 1.1)
			for i in n:
				var a := TAU * i / n + rng.randf_range(-0.2, 0.2)
				var out := Vector3(cos(a), 0, sin(a))
				var up := (Vector3.UP + out * rng.randf_range(0.1, 0.4)).normalized() * hgt
				var right := out.cross(Vector3.UP).normalized() * hgt * 0.5
				var nn := (out * 0.5 + Vector3.UP * 0.5).normalized()
				leaves.card(out * 0.05, up, right, rect, [nn, nn, nn, nn], Color(0.6, 0.0, rng.randf()), Color(1.0, 1.0, rng.randf()))
		"farn":
			var n := 8
			var rect := VegTextures.cell_rect(VegTextures.FERN)
			var s := rng.randf_range(0.6, 0.8)
			for i in n:
				var a := TAU * i / n + rng.randf_range(-0.25, 0.25)
				var out := Vector3(cos(a), 0, sin(a))
				var up := (out * 0.8 + Vector3.UP * rng.randf_range(0.6, 1.0)).normalized() * s
				var right := out.cross(Vector3.UP).normalized() * s * 0.5
				var nn := (out * 0.3 + Vector3.UP * 0.7).normalized()
				leaves.card(Vector3.ZERO, up, right, rect, [nn, nn, nn, nn], Color(0.55, 0.0, rng.randf()), Color(1.0, 0.8, rng.randf()))
		"lavendel":
			var n := 6
			var rect := VegTextures.cell_rect(VegTextures.LAVENDER)
			var s := rng.randf_range(0.5, 0.65)
			for i in n:
				var a := TAU * i / n + rng.randf_range(-0.3, 0.3)
				var out := Vector3(cos(a), 0, sin(a))
				var up := (Vector3.UP + out * 0.25).normalized() * s
				var right := out.cross(Vector3.UP).normalized() * s * 0.5
				var nn := (out * 0.4 + Vector3.UP * 0.6).normalized()
				leaves.card(out * 0.04, up, right, rect, [nn, nn, nn, nn], Color(0.6, 0.0, rng.randf()), Color(1.0, 0.9, rng.randf()))
	return VegMesh.build([[core, core_mm_material], [leaves, leaf_mm_material]])


## Höhe eines Strauchs (Kollision): grob nach Art
static func shrub_height(kind: String) -> float:
	return {"kugel": 0.8, "strauch": 1.4, "bluehstrauch": 1.0, "ziergras": 1.0, "farn": 0.6, "lavendel": 0.55}.get(kind, 0.8)


## unregelmäßiges Ellipsoid (Laubkern)
func _blob(m: VegMesh, c: Vector3, r: Vector3, rng: RandomNumberGenerator) -> void:
	var rings := 6
	var segs := 9
	var start := m.size()
	var off := rng.randf() * 100.0
	for j in rings + 1:
		var th := PI * float(j) / rings
		for i in segs + 1:
			var ph := TAU * float(i) / segs
			var dir := Vector3(sin(th) * cos(ph), cos(th), sin(th) * sin(ph))
			var s := 1.0 + noise.get_noise_3d(dir.x * 1.3 + off, dir.y * 1.3, dir.z * 1.3) * 0.25
			var p := c + dir * r * s
			p.y = maxf(p.y, 0.02)
			var ao := clampf(0.45 + 0.55 * (dir.y * 0.5 + 0.5), 0.4, 1.0)
			m.vert(p, dir, Vector2.ZERO, Color(ao, 0.0, 0.0))
	for j in rings:
		for i in segs:
			var a := start + j * (segs + 1) + i
			var b := a + segs + 1
			var out := m.v[a] - c
			m.tri(a, a + 1, b + 1, out)
			m.tri(a, b + 1, b, out)


## Blattkarten in/auf einem Ellipsoid verteilen (außen dichter), nach außen gerichtet
func _scatter(m: VegMesh, rng: RandomNumberGenerator, c: Vector3, r: Vector3, count: int, cell: int, size: float, wind_base: float, top_bias: float) -> void:
	var rect := VegTextures.cell_rect(cell)
	for i in count:
		var dir := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1) + top_bias, rng.randf_range(-1, 1)).normalized()
		var depth := pow(rng.randf(), 0.35)
		var p := c + dir * r * depth
		if p.y < 0.03:
			p.y = 0.03 + rng.randf() * 0.05
		var rnd := Vector3(rng.randf_range(-1, 1), rng.randf_range(-1, 1), rng.randf_range(-1, 1)).normalized()
		var up := (dir * 0.7 + rnd * 0.45 + Vector3.UP * 0.3).normalized()
		var s := size * rng.randf_range(0.8, 1.2)
		var right := up.cross(rnd).normalized() * s * 0.5
		if right.length() < 0.01:
			continue
		var ao := clampf(0.35 + 0.65 * depth * (0.7 + 0.3 * (dir.y * 0.5 + 0.5)), 0.3, 1.0)
		var nn := (dir * 0.8 + Vector3.UP * 0.2).normalized()
		var phase := rng.randf()
		m.card(p - up * s * 0.3, up * s, right, rect, [nn, nn, nn, nn], Color(ao * 0.9, wind_base, phase), Color(ao, wind_base + 0.35, phase))


## ---------------------------------------------------------------- Blumenbeet (einmalig je Beet)
## Beet über dem Rechteck (Weltkoordinaten); Mesh lokal zur Mitte. Reihen: hinten hohe Stauden, vorne niedrig.
## `front` = Richtung zum Betrachter/Weg (Einheitsvektor in xz), bestimmt die Reihenfolge.
func flower_bed(rect: Rect2, seed: int, front := Vector2(0, -1)) -> Dictionary:
	var rng := RandomNumberGenerator.new()
	rng.seed = seed
	var center := Vector3(rect.get_center().x, 0.0, rect.get_center().y)
	var m := VegMesh.new()
	var hx := rect.size.x * 0.5 - 0.15
	var hz := rect.size.y * 0.5 - 0.15
	var palettes := [
		[VegTextures.LAVENDER, VegTextures.FLOWER_WHITE, VegTextures.FLOWER_RED],
		[VegTextures.GRASS_TALL, VegTextures.FLOWER_YELLOW, VegTextures.FLOWER_WHITE],
		[VegTextures.FERN, VegTextures.FLOWER_RED, VegTextures.IVY],
		[VegTextures.LAVENDER, VegTextures.FLOWER_YELLOW, VegTextures.WILD],
	]
	var pal: Array = palettes[rng.randi() % palettes.size()]
	var count := int(rect.size.x * rect.size.y * 5.5)
	var fdir := Vector3(front.x, 0, front.y)
	for i in count:
		var p := Vector3(rng.randf_range(-hx, hx), 0.04, rng.randf_range(-hz, hz))
		# 0 = hinten … 1 = vorne
		var depth := clampf(0.5 + p.dot(fdir) / maxf(0.01, absf(fdir.x) * hx + absf(fdir.z) * hz) * 0.5, 0.0, 1.0)
		var row := clampi(int(depth * 3.0 + rng.randf_range(-0.35, 0.35)), 0, 2)
		var cell: int = pal[row]
		var s := [0.75, 0.5, 0.38][row] as float
		s *= rng.randf_range(0.8, 1.2)
		var rect_uv := VegTextures.cell_rect(cell)
		if cell == VegTextures.IVY:
			var right := Vector3(1, 0, 0).rotated(Vector3.UP, rng.randf() * TAU) * s * 0.5
			var fwd := right.cross(Vector3.UP).normalized() * s
			m.card(p - fwd * 0.5 + Vector3(0, 0.02, 0), fwd, right, rect_uv, [Vector3.UP, Vector3.UP, Vector3.UP, Vector3.UP], Color(0.85, 0.0, rng.randf()), Color(0.9, 0.1, rng.randf()))
			continue
		for k in 2:
			var a := rng.randf() * PI + k * PI * 0.5
			var out := Vector3(cos(a), 0, sin(a))
			var up := (Vector3.UP + out * rng.randf_range(-0.15, 0.15)).normalized() * s
			var right := out * s * 0.5
			var nn := (out.cross(Vector3.UP) * 0.4 + Vector3.UP * 0.6).normalized()
			var phase := rng.randf()
			m.card(p, up, right, rect_uv, [nn, nn, nn, nn], Color(0.55, 0.0, phase), Color(1.0, 0.8, phase))
	stats.beds += 1
	return {"mesh": VegMesh.build([[m, leaf_material]]), "center": center}


## ---------------------------------------------------------------- Raster-Meshes
## Grasbüschel: 8 Halme (Viereck + Spitze = 3 Dreiecke), Höhe ~0,18–0,4 m; COLOR.r = Höhe im Halm, G/B = Zufall
func grass_clump() -> ArrayMesh:
	var rng := RandomNumberGenerator.new()
	rng.seed = 99
	var m := VegMesh.new()
	for b in 8:
		var a := rng.randf() * TAU
		var base := Vector3(cos(a), 0, sin(a)) * rng.randf_range(0.0, 0.17)
		var face := rng.randf() * TAU
		var side := Vector3(cos(face), 0, sin(face))
		var lean := side.cross(Vector3.UP) * rng.randf_range(0.05, 0.2)
		var h := rng.randf_range(0.18, 0.4)
		var w := rng.randf_range(0.013, 0.021)
		var g := rng.randf()
		var ph := rng.randf()
		var nrm := side.cross(Vector3.UP).normalized()
		var i0 := m.size()
		for s in 2:
			var t := 0.55 * float(s)
			var c := base + lean * t * t + Vector3.UP * h * t
			var ww := w * (1.0 - t * 0.7)
			m.vert(c - side * ww, nrm, Vector2(0, 1.0 - t), Color(t, g, ph))
			m.vert(c + side * ww, nrm, Vector2(1, 1.0 - t), Color(t, g, ph))
		var tip := m.vert(base + lean * 1.2 + Vector3.UP * h, nrm, Vector2(0.5, 0.0), Color(1.0, g, ph))
		m.idx.append_array([i0, i0 + 1, i0 + 3, i0, i0 + 3, i0 + 2, i0 + 2, i0 + 3, tip])
	return VegMesh.build([[m, null]])


## Kleinpflanze: zwei senkrechte gekreuzte Karten (0,5 × 0,45 m, COLOR.r = 0) + eine liegende Karte (COLOR.r = 1);
## UV 0..1 – der Shader wählt die Atlaszelle
func small_plant() -> ArrayMesh:
	var m := VegMesh.new()
	var r := Rect2(0, 0, 1, 1)
	for k in 2:
		var a := k * PI * 0.5
		var right := Vector3(cos(a), 0, sin(a)) * 0.25
		var nn := (right.cross(Vector3.UP).normalized() * 0.4 + Vector3.UP * 0.6).normalized()
		m.card(Vector3.ZERO, Vector3.UP * 0.45, right, r, [nn, nn, nn, nn], Color(0, 0, 0), Color(0, 1, 0))
	m.card(Vector3(0, 0.03, -0.35), Vector3(0, 0, 0.7), Vector3(0.35, 0, 0), r, [Vector3.UP, Vector3.UP, Vector3.UP, Vector3.UP], Color(1, 0, 0), Color(1, 0, 0))
	return VegMesh.build([[m, null]])

class_name CityTextures
extends RefCounted
## Kleine, beim Start gezeichnete Texturen des Straßenraums (G6) – eigene Designs nach den Atlanten des Hauptspiels
## (src/world/rooms/streetscape.ts): Verkehrszeichen (Formen; Ziffern/Buchstaben als Label3D), Plakate der
## Litfaßsäulen und Haltestellen, Schachtdeckel und Straßenabläufe (Alpha).

const SIGN_CELLS := ["speed30", "speed50", "zebra", "giveway", "noparking", "bus", "backCircle", "backTriangle", "backSquare"]
const CELL := 128

static var _cache := {}


static func _img(w: int, h: int, bg := Color(0, 0, 0, 0)) -> Image:
	var img := Image.create(w, h, false, Image.FORMAT_RGBA8)
	img.fill(bg)
	return img


static func _tex(img: Image) -> Texture2D:
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


static func _circle(img: Image, cx: float, cy: float, r: float, col: Color, ring := 0.0, ring_col := Color.BLACK) -> void:
	for y in range(int(cy - r - 1), int(cy + r + 2)):
		for x in range(int(cx - r - 1), int(cx + r + 2)):
			if x < 0 or y < 0 or x >= img.get_width() or y >= img.get_height():
				continue
			var d := Vector2(x + 0.5 - cx, y + 0.5 - cy).length()
			if d > r + 0.5:
				continue
			var a := clampf(r + 0.5 - d, 0.0, 1.0)
			var c := ring_col if ring > 0.0 and d > r - ring else col
			img.set_pixel(x, y, Color(c.r, c.g, c.b, maxf(a, img.get_pixel(x, y).a)))


static func _triangle(img: Image, a: Vector2, b: Vector2, c: Vector2, col: Color) -> void:
	var x0 := int(minf(a.x, minf(b.x, c.x)))
	var x1 := int(maxf(a.x, maxf(b.x, c.x))) + 1
	var y0 := int(minf(a.y, minf(b.y, c.y)))
	var y1 := int(maxf(a.y, maxf(b.y, c.y))) + 1
	for y in range(y0, y1):
		for x in range(x0, x1):
			var p := Vector2(x + 0.5, y + 0.5)
			if Geometry2D.point_is_inside_triangle(p, a, b, c):
				img.set_pixel(x, y, col)


static func _line(img: Image, a: Vector2, b: Vector2, w: float, col: Color) -> void:
	var r := Rect2(a, Vector2.ZERO).expand(b).grow(w)
	for y in range(int(r.position.y), int(r.end.y) + 1):
		for x in range(int(r.position.x), int(r.end.x) + 1):
			var p := Vector2(x + 0.5, y + 0.5)
			var t := clampf((p - a).dot(b - a) / maxf((b - a).length_squared(), 0.001), 0.0, 1.0)
			if p.distance_to(a.lerp(b, t)) <= w * 0.5:
				img.set_pixel(x, y, col)


## Verkehrszeichen-Atlas: eine Zeile, Zellen wie SIGN_CELLS
static func signs() -> Texture2D:
	if _cache.has("signs"):
		return _cache.signs
	var img := _img(CELL * SIGN_CELLS.size(), CELL)
	var white := Color("f4f4f2")
	var red := Color("c8202a")
	var blue := Color("1f57a8")
	var back := Color("8f959b")
	for i in SIGN_CELLS.size():
		var cx := i * CELL + 64.0
		var cy := 64.0
		match SIGN_CELLS[i]:
			"speed30", "speed50":
				_circle(img, cx, cy, 58, white, 13, red)
			"noparking":
				_circle(img, cx, cy, 58, blue, 13, red)
				_line(img, Vector2(cx - 36, cy - 36), Vector2(cx + 36, cy + 36), 12, red)
			"zebra":
				img.fill_rect(Rect2i(int(cx) - 58, 6, 116, 116), blue)
				_triangle(img, Vector2(cx, cy - 46), Vector2(cx - 46, cy + 40), Vector2(cx + 46, cy + 40), white)
				_circle(img, cx + 2, cy - 14, 7, Color("111111"))
				img.fill_rect(Rect2i(int(cx) - 3, int(cy) - 6, 8, 22), Color("111111"))
				img.fill_rect(Rect2i(int(cx) - 16, int(cy) + 24, 34, 5), Color("111111"))
				img.fill_rect(Rect2i(int(cx) - 10, int(cy) + 32, 34, 5), Color("111111"))
			"giveway":
				_triangle(img, Vector2(cx, cy + 56), Vector2(cx - 60, cy - 48), Vector2(cx + 60, cy - 48), red)
				_triangle(img, Vector2(cx, cy + 36), Vector2(cx - 40, cy - 36), Vector2(cx + 40, cy - 36), white)
			"bus":
				_circle(img, cx, cy, 58, Color("f2c20f"), 13, Color("2a8a3a"))
			"backCircle":
				_circle(img, cx, cy, 58, back)
			"backTriangle":
				_triangle(img, Vector2(cx, cy + 56), Vector2(cx - 60, cy - 48), Vector2(cx + 60, cy - 48), back)
			"backSquare":
				img.fill_rect(Rect2i(int(cx) - 58, 6, 116, 116), back)
	_cache.signs = _tex(img)
	return _cache.signs


static func sign_rect(kind: String) -> Rect2:
	var i := maxi(0, SIGN_CELLS.find(kind))
	var w := 1.0 / SIGN_CELLS.size()
	return Rect2(i * w + 0.002, 0.0, w - 0.004, 1.0)


static func back_of(kind: String) -> String:
	match kind:
		"giveway":
			return "backTriangle"
		"zebra":
			return "backSquare"
	return "backCircle"


## Plakate (4 Motive nebeneinander): Farbflächen, Streifen, Kreise – abstrakt, keine Marken
static func posters() -> Texture2D:
	if _cache.has("posters"):
		return _cache.posters
	var img := _img(512, 256, Color.WHITE)
	var rng := RandomNumberGenerator.new()
	rng.seed = 99
	var palettes := [[Color("1d3557"), Color("e63946"), Color("f1faee")], [Color("2a9d8f"), Color("e9c46a"), Color("264653")], [Color("6a4c93"), Color("ffca3a"), Color("ff595e")], [Color("0b6e4f"), Color("f4f1de"), Color("e07a5f")]]
	for k in 4:
		var pal: Array = palettes[k]
		var x0 := k * 128
		img.fill_rect(Rect2i(x0 + 4, 4, 120, 248), pal[0])
		img.fill_rect(Rect2i(x0 + 4, 150, 120, 70), pal[1])
		_circle(img, x0 + 64, 90, 34 + rng.randi() % 10, pal[2])
		for j in 4:
			img.fill_rect(Rect2i(x0 + 14, 160 + j * 14, 60 + rng.randi() % 40, 6), pal[2])
		img.fill_rect(Rect2i(x0 + 4, 228, 120, 20), pal[2].darkened(0.2))
	_cache.posters = _tex(img)
	return _cache.posters


## Schachtdeckel (links, rund) und Straßenablauf (rechts, Gitter); Alpha außerhalb
static func decals() -> Texture2D:
	if _cache.has("decals"):
		return _cache.decals
	var img := _img(256, 128)
	var iron := Color(0.24, 0.25, 0.26)
	var dark := Color(0.1, 0.1, 0.11)
	_circle(img, 64, 64, 60, iron, 6, Color(0.32, 0.33, 0.34))
	for r in [16.0, 30.0, 44.0]:
		for a in 64:
			var ang := TAU * a / 64.0
			var p: Vector2 = Vector2(64, 64) + Vector2(cos(ang), sin(ang)) * r
			img.set_pixel(int(p.x), int(p.y), dark)
	for k in range(-40, 48, 8):
		_line(img, Vector2(64 + k, 24), Vector2(64 + k, 104), 2, dark.lightened(0.1))
	img.fill_rect(Rect2i(136, 24, 112, 80), Color(0.3, 0.31, 0.32))
	for k in 10:
		img.fill_rect(Rect2i(144 + k * 10, 32, 5, 64), dark)
	_cache.decals = _tex(img)
	return _cache.decals

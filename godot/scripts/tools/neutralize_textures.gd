extends SceneTree
## Werkzeug (G2, GRAPHICS_UPGRADE.md): erzeugt farbneutrale Varianten von Farbtexturen, deren Fotofarbe nicht passt
## (z. B. Rasen bei Poly Haven nur oliv-bräunlich). Die Helligkeitsstruktur bleibt, die Farbe kommt danach über die
## Tönung der Materialbibliothek. Ergebnis: <set>/<set>_diffn_1k.jpg (CC0-Quelle, Bearbeitung erlaubt).
## Aufruf: godot --headless --path godot --script res://scripts/tools/neutralize_textures.gd

## Satz → Anteil der ursprünglichen Farbe (0 = rein grau, 1 = unverändert)
const SETS := {
	"sparse_grass": 0.0,
	"concrete_pavers": 0.25,
	"dirty_carpet": 0.0,
	"square_floor": 0.15,
}
## mittlere Helligkeit des Ergebnisses (die Tönung multipliziert darauf)
const TARGET_MEAN := 0.82


func _init() -> void:
	for set_name in SETS.keys():
		var src := ProjectSettings.globalize_path(MaterialLibrary.map_path(set_name, "diff"))
		var img := Image.load_from_file(src)
		if img == null or img.is_empty():
			push_error("fehlt: " + src)
			continue
		img.convert(Image.FORMAT_RGB8)
		var w := img.get_width()
		var h := img.get_height()
		var sum := 0.0
		for y in h:
			for x in w:
				sum += img.get_pixel(x, y).get_luminance()
		var mean := maxf(0.01, sum / float(w * h))
		var keep: float = SETS[set_name]
		for y in h:
			for x in w:
				var c := img.get_pixel(x, y)
				var k := TARGET_MEAN / mean
				var l := c.get_luminance() * k
				var grey := Color(l, l, l)
				var tinted := Color(c.r * k, c.g * k, c.b * k)
				var o := grey.lerp(tinted, keep)
				img.set_pixel(x, y, Color(clampf(o.r, 0, 1), clampf(o.g, 0, 1), clampf(o.b, 0, 1)))
		var out := src.replace("_diff_1k.jpg", "_diffn_1k.jpg")
		img.save_jpg(out, 0.92)
		print("%s: Mittel %.2f → %.2f, Farbanteil %.0f %% → %s" % [set_name, mean, TARGET_MEAN, keep * 100.0, out.get_file()])
	quit()

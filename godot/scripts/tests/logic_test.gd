extends SceneTree
## Logiktest der Portierung (GRAPHICS_UPGRADE.md, Teil B, Regel 3): Godot rechnet die Testfälle nach, die TypeScript
## mit `npm run world:export` nach data/testcases.json schreibt, und prüft die neuen Datendateien.
## Aufruf: godot --headless --path godot --script res://scripts/tests/logic_test.gd   (npm run godot:logictest)

var errors := 0


func _init() -> void:
	_atmosphere()
	_data_files()
	print("LOGICTEST %s (%d Fehler)" % ["OK" if errors == 0 else "FEHLER", errors])
	quit(0 if errors == 0 else 1)


func _check(ok: bool, text: String) -> void:
	if ok:
		print("LOGICTEST ok    " + text)
	else:
		errors += 1
		print("LOGICTEST FEHLER " + text)


static func _load(path: String) -> Variant:
	var f := FileAccess.open(path, FileAccess.READ)
	if f == null:
		return null
	return JSON.parse_string(f.get_as_text())


func _close_c(c: Color, a: Array, eps: float) -> bool:
	return absf(c.r - float(a[0])) < eps and absf(c.g - float(a[1])) < eps and absf(c.b - float(a[2])) < eps


## Tageszeit: SkyModel.sky_at muss skyAt aus src/world/atmosphere.ts entsprechen
func _atmosphere() -> void:
	var data: Variant = _load("res://data/testcases.json")
	if not (data is Dictionary) or not data.has("atmosphere"):
		_check(false, "data/testcases.json fehlt – npm run world:export")
		return
	var bad := []
	var cases: Array = data.atmosphere
	for c in cases:
		var s := SkyModel.sky_at(float(c.minute))
		var d: Vector3 = s.sun_dir
		var exp_dir: Array = c.sunDir
		var ok := absf(s.elevation - float(c.elevation)) < 1e-3
		ok = ok and d.distance_to(Vector3(exp_dir[0], exp_dir[1], exp_dir[2])) < 1e-3
		ok = ok and absf(s.sun_energy - float(c.sunIntensity)) < 1e-3
		ok = ok and absf(s.night - float(c.night)) < 1e-3
		ok = ok and absf(s.ambient - float(c.ambient)) < 1e-3
		ok = ok and absf(s.exposure - float(c.exposure)) < 1e-3
		ok = ok and _close_c(s.sun_color, c.sunColor, 2e-3) and _close_c(s.top, c.top, 2e-3)
		ok = ok and _close_c(s.horizon, c.horizon, 2e-3) and _close_c(s.ground, c.ground, 2e-3)
		if not ok:
			bad.append(int(c.minute))
	_check(cases.size() == 96 and bad.is_empty(), "Tageszeit wie TypeScript an %d Zeitpunkten%s" % [cases.size(), "" if bad.is_empty() else " – Abweichung bei Minute %s" % str(bad.slice(0, 5))])


## Neue Weltdaten (G0): Siedlung und Straßenraum vorhanden und plausibel
func _data_files() -> void:
	var res: Variant = _load("res://data/residential.json")
	_check(res is Dictionary and (res.houses as Array).size() >= 40, "residential.json: %d Häuser" % (res.houses.size() if res is Dictionary else 0))
	if res is Dictionary:
		var units := 0
		var windows := 0
		var rooms := 0
		for h in res.houses:
			units += (h.units as Array).size()
			windows += (h.windows as Array).size()
			rooms += (h.rooms as Array).size()
		_check(units > 0 and windows > 0 and rooms > 0, "Siedlung: %d Wohnungen, %d Fenster, %d Räume" % [units, windows, rooms])
	var st: Variant = _load("res://data/streetscape.json")
	_check(st is Dictionary and (st.furniture as Array).size() > 0 and (st.shopfronts as Array).size() > 0, "streetscape.json: %d Möbel, %d Schaufenster, %d Parkautos" % [st.furniture.size(), st.shopfronts.size(), st.parkedCars.size()] if st is Dictionary else "streetscape.json fehlt")

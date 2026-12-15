class_name SkyModel
extends RefCounted
## Reines Tageszeitmodell (ohne Szene, ohne Kern): Sonnen-/Mondstand, Lichtfarbe und -stärke, Himmelsfarben,
## Umgebungslicht und Belichtung je Spielminute. Wird von Atmosphere angewendet und im Logiktest gegen die
## TypeScript-Testfälle (data/testcases.json, `skyAt` in src/world/atmosphere.ts) geprüft. Farben in sRGB.


static func sky_at(minute_of_day: float) -> Dictionary:
	var m := fposmod(minute_of_day, 1440.0)
	# Sonnenbogen 6:00–20:30 (Sommer), Höchststand ~58° gegen 13:15
	var t := (m - 360.0) / 870.0
	var elev := sin(clampf(t, -0.2, 1.2) * PI) * 58.0
	var day := smoothstep(-4.0, 14.0, elev)
	var dusk := clampf(1.0 - absf(elev - 4.0) / 12.0, 0.0, 1.0)
	var s := {"elevation": elev, "day": day, "dusk": dusk, "night": 1.0 - smoothstep(-6.0, 6.0, elev)}
	if elev > -3.0:
		s.rot = Vector3(-maxf(elev, 2.0), lerpf(110.0, 250.0, clampf(t, 0.0, 1.0)), 0)
		s.sun_energy = 1.4 * smoothstep(-3.0, 22.0, elev)
		s.sun_color = Color("ff9a52").lerp(Color("fff3e0"), smoothstep(0.0, 25.0, elev))
	else:
		# Mondlicht
		s.rot = Vector3(-42.0, 205.0, 0)
		s.sun_energy = 0.14
		s.sun_color = Color("9fb6ff")
	var r: Vector3 = s.rot
	# Richtung zur Lichtquelle = +Z der gedrehten Achse (das Licht strahlt entlang −Z)
	s.sun_dir = Basis.from_euler(Vector3(deg_to_rad(r.x), deg_to_rad(r.y), 0)).z
	s.top = Color("0b1226").lerp(Color("3f72be"), day)
	s.horizon = Color("1b2338").lerp(Color("b8cde2"), day).lerp(Color("eaa576"), dusk * 0.75)
	s.ground = Color("2a2724").lerp(Color("5f5b55"), day)
	s.ambient = lerpf(0.22, 0.78, day)
	s.exposure = lerpf(1.25, 1.0, day)
	return s

class_name GuardSim
extends RefCounted
## Nachtwache im Kundengebäude (G9e) – Port von stepGuard (src/systems/night/guards.ts), gleiche Regeln:
## Patrouille entlang der Route des Grundrisses → Verdacht (kurz gesehen oder Lärm gehört; geht zur letzten Position)
## → Alarm (eindeutig erkannt) → Verfolgung (schneller hinterher; auf 1,1 m herangekommen = gestellt).
## Koordinaten lokal zur Grundrissvorlage, Blickrichtung `dir` in Grad (atan2(dz, dx)).

var x := 0.0
var z := 0.0
var dir := 0.0
var target := 0
var mode := "patrouille"
var suspicion := 0.0
var last_seen: Variant = null      ## Vector2 oder null
var wait := 0.0
var reported := false
var caught := false


static func create(layout: Dictionary, start := 0) -> GuardSim:
	var g := GuardSim.new()
	var patrol: Array = layout.patrol
	var p: Array = patrol[start % patrol.size()]
	g.x = float(p[0])
	g.z = float(p[1])
	g.target = (start + 1) % patrol.size()
	return g


func _toward(tx: float, tz: float, speed: float, dt: float) -> bool:
	var dx := tx - x
	var dz := tz - z
	var d := sqrt(dx * dx + dz * dz)
	if d < 0.05:
		return true
	var stp := minf(d, speed * dt)
	x += dx / d * stp
	z += dz / d * stp
	var want := rad_to_deg(atan2(dz, dx))
	var diff := fposmod(want - dir + 540.0, 360.0) - 180.0
	dir += clampf(diff, -360.0 * dt, 360.0 * dt)
	return d - stp < 0.05


## Ein Schritt. player: {x, z, crouch, noise} oder {}; Rückgabe {spotted, caught, seeing}
func step(layout: Dictionary, dt: float, player: Dictionary, vigilance: float, activity: String, det: Dictionary, speeds: Dictionary) -> Dictionary:
	var res := {"spotted": false, "caught": false, "seeing": 0.0}
	if activity == "frei" or caught:
		return res
	if not player.is_empty():
		var range_ := float(det.guardRange) * (float(det.crouchFactor) if player.crouch else 1.0) * (0.6 if activity == "pause" else 1.0)
		var sight := NightOps.cone_strength(x, z, dir, float(det.guardFov), range_, float(player.x), float(player.z))
		var dist := Vector2(float(player.x) - x, float(player.z) - z).length()
		var noise := float(player.noise)
		var hear := noise * 0.6 if noise > 0.0 and dist < 2.0 + noise * 9.0 else 0.0
		res.seeing = sight
		if sight > 0.0:
			suspicion = minf(1.0, suspicion + sight * vigilance * dt / float(det.fillSeconds))
			last_seen = Vector2(float(player.x), float(player.z))
		elif hear > 0.0:
			suspicion = minf(0.95, suspicion + hear * dt)
			last_seen = Vector2(float(player.x), float(player.z))
		elif mode != "verfolgung":
			suspicion = maxf(0.0, suspicion - float(det.decay) * dt * 0.5)
		if suspicion >= 1.0 and not reported:
			reported = true
			mode = "verfolgung"
			res.spotted = true
		elif reported and sight > 0.15:
			mode = "verfolgung"
		if mode == "verfolgung" and not caught and dist < 1.1:
			caught = true
			res.caught = true
			return res
	if mode == "verfolgung" and last_seen != null:
		if not player.is_empty() and float(res.seeing) > 0.0:
			last_seen = Vector2(float(player.x), float(player.z))
		var ls: Vector2 = last_seen
		if _toward(ls.x, ls.y, float(speeds.chase), dt) and float(res.seeing) == 0.0:
			mode = "alarm"
			wait = 4.0
		return res
	if suspicion > 0.3 and last_seen != null and mode != "alarm":
		mode = "verdacht"
		var ls2: Vector2 = last_seen
		if _toward(ls2.x, ls2.y, float(speeds.search), dt):
			last_seen = null
			wait = 2.5
		return res
	if wait > 0.0:
		wait -= dt
		dir += 50.0 * dt
		return res
	if mode == "verdacht":
		mode = "patrouille"
	if activity == "pause":
		mode = "pause"
		var home: Array = layout.patrol[0]
		if _toward(float(home[0]), float(home[1]), float(speeds.patrol), dt):
			dir += 15.0 * dt
		return res
	if mode == "pause":
		mode = "patrouille"
	var p: Array = layout.patrol[target]
	if _toward(float(p[0]), float(p[1]), float(speeds.search) if mode == "alarm" else float(speeds.patrol), dt):
		target = (target + 1) % (layout.patrol as Array).size()
		wait = 1.2
	return res

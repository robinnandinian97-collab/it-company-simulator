class_name Gps
extends RefCounted
## Routenplanung (Phase 7) über den Straßengraph der Weltdaten (city.nodes/edges) mit Godots AStar3D.
## Route = aktuelle Position → nächster Punkt auf einer Straße → Kreuzungen → Zufahrt des Ziels.
## Gleiche Längen wie routePath()/routeLength() in src/data/city.ts (geprüft mit routeMeters der Grundstücke).

var nodes := {}          ## Knoten-ID → Vector2 (x, z)
var node_index := {}     ## Knoten-ID → AStar-Punkt
var edges: Array = []    ## {id, a, b, pa: Vector2, pb: Vector2, length}
var edge_by_id := {}
var astar := AStar3D.new()


func build(city: Dictionary) -> void:
	var i := 0
	for n in city.nodes:
		var p := Vector2(n.x, n.z)
		nodes[str(n.id)] = p
		node_index[str(n.id)] = i
		astar.add_point(i, Vector3(p.x, 0, p.y))
		i += 1
	for e in city.edges:
		var ed := {"id": str(e.id), "a": str(e.a), "b": str(e.b), "pa": nodes[str(e.a)], "pb": nodes[str(e.b)], "length": float(e.length)}
		edges.append(ed)
		edge_by_id[ed.id] = ed
		astar.connect_points(node_index[ed.a], node_index[ed.b], true)


## Nächster Punkt auf der Straßenmitte: {edge, t, point, dist}
func project(p: Vector2) -> Dictionary:
	var best := {}
	var best_d := INF
	for e in edges:
		var ab: Vector2 = e.pb - e.pa
		var t := clampf((p - e.pa).dot(ab) / ab.length_squared(), 0.0, 1.0)
		var q: Vector2 = e.pa + ab * t
		var d := p.distance_to(q)
		if d < best_d:
			best_d = d
			best = {"edge": e.id, "t": t, "point": q, "dist": d}
	return best


func point_of(rp: Dictionary) -> Vector2:
	var e: Dictionary = edge_by_id[str(rp.edge)]
	return (e.pa as Vector2).lerp(e.pb, float(rp.t))


func _path_len(ids: PackedInt64Array) -> float:
	var s := 0.0
	for k in range(1, ids.size()):
		s += astar.get_point_position(ids[k - 1]).distance_to(astar.get_point_position(ids[k]))
	return s


## Route zwischen zwei Netzpunkten {edge, t}: {points: PackedVector2Array (Straßenmitte), length}
func route(from_rp: Dictionary, to_rp: Dictionary) -> Dictionary:
	var ef: Dictionary = edge_by_id[str(from_rp.edge)]
	var et: Dictionary = edge_by_id[str(to_rp.edge)]
	var s := point_of(from_rp)
	var g := point_of(to_rp)
	if ef.id == et.id:
		return {"points": PackedVector2Array([s, g]), "length": s.distance_to(g)}
	var best_len := INF
	var best_ids := PackedInt64Array()
	for a in [ef.a, ef.b]:
		for b in [et.a, et.b]:
			var ids := astar.get_id_path(node_index[a], node_index[b])
			if ids.is_empty():
				continue
			var l := s.distance_to(nodes[a]) + _path_len(ids) + (nodes[b] as Vector2).distance_to(g)
			if l < best_len - 1e-6:
				best_len = l
				best_ids = ids
	var pts := PackedVector2Array([s])
	for id in best_ids:
		var p3 := astar.get_point_position(id)
		pts.append(Vector2(p3.x, p3.z))
	pts.append(g)
	# doppelte Punkte entfernen (Start/Ziel genau auf einem Knoten)
	var clean := PackedVector2Array()
	for p in pts:
		if clean.is_empty() or clean[clean.size() - 1].distance_to(p) > 0.01:
			clean.append(p)
	return {"points": clean, "length": best_len}


## Route von einer freien Position (Fahrzeug, Figur) zum Netzpunkt des Ziels
func route_from(pos: Vector2, to_rp: Dictionary) -> Dictionary:
	var pr := project(pos)
	var r := route(pr, to_rp)
	var pts: PackedVector2Array = r.points
	if pr.dist > 0.5:
		pts.insert(0, pos)
	return {"points": pts, "length": float(r.length) + float(pr.dist)}


## Restlänge entlang einer Route ab der Position (Projektion auf die Polylinie) und Abstand zur Route
static func remaining(points: PackedVector2Array, pos: Vector2) -> Vector2:
	var best_d := INF
	var best_i := 0
	var best_q := Vector2.ZERO
	for i in range(1, points.size()):
		var a := points[i - 1]
		var b := points[i]
		var ab := b - a
		var t := 0.0 if ab.length_squared() < 1e-9 else clampf((pos - a).dot(ab) / ab.length_squared(), 0.0, 1.0)
		var q := a + ab * t
		var d := pos.distance_to(q)
		if d < best_d:
			best_d = d
			best_i = i
			best_q = q
	var rest := best_q.distance_to(points[best_i]) if points.size() > 1 else 0.0
	for i in range(best_i + 1, points.size()):
		rest += points[i - 1].distance_to(points[i])
	return Vector2(rest, best_d)


## Polylinie auf die rechte Fahrspur versetzen (Rechtsverkehr: rechts = (-dir.y, dir.x))
static func offset_right(points: PackedVector2Array, offset: float) -> PackedVector2Array:
	var out := PackedVector2Array()
	for i in points.size():
		var d := Vector2.ZERO
		if i > 0:
			d += (points[i] - points[i - 1]).normalized()
		if i < points.size() - 1:
			d += (points[i + 1] - points[i]).normalized()
		d = d.normalized() if d.length() > 1e-6 else Vector2(0, 1)
		out.append(points[i] + Vector2(-d.y, d.x) * offset)
	return out

class_name HumanPoser
extends SkeletonModifier3D
## Nach der Animation (G8): Körperbau über Knochenskalierung, Gesten als Armrichtungen über der Animation,
## Blick (Kopf zur Spielfigur, Umschauen, Handy), Gegenstände an den Händen – wie `anim.update` in human.ts.

var human: Human
var skel: Skeleton3D
## Knochen → Skalierung (Körperbau; Kinder zurückskaliert)
var scales := {}
var _bones := {}


func bone(name: String) -> int:
	if not _bones.has(name):
		_bones[name] = skel.find_bone(name)
	return _bones[name]


func _process_modification_with_delta(_delta: float) -> void:
	var sk := get_skeleton()
	if sk == null or human == null:
		return
	for b: int in scales:
		sk.set_bone_pose_scale(b, scales[b])
	human._pose(self, sk)


## Knochen so drehen, dass seine Längsachse (+Y) in Weltrichtung `dir` zeigt (Gewicht w)
func aim(sk: Skeleton3D, b: int, dir: Vector3, w: float) -> void:
	if w <= 0.001 or b < 0:
		return
	var parent := sk.get_bone_parent(b)
	if parent < 0:
		return
	var gp := sk.get_bone_global_pose(b)
	var gq := gp.basis.orthonormalized().get_rotation_quaternion()
	var cur := (gq * Vector3.UP).normalized()
	var dir_s := (sk.global_transform.basis.orthonormalized().inverse() * dir).normalized()
	if cur.dot(dir_s) > 0.99999:
		return
	var world_q := Quaternion(cur, dir_s) * gq
	var pq := sk.get_bone_global_pose(parent).basis.orthonormalized().get_rotation_quaternion()
	var target := (pq.inverse() * world_q).normalized()
	sk.set_bone_pose_rotation(b, sk.get_bone_pose_rotation(b).slerp(target, minf(1.0, w)))


## Drehung um eine Weltachse (wie rotateOnWorldAxis: vor die lokale Drehung gesetzt, Achse im Elternraum)
func turn(sk: Skeleton3D, b: int, axis_world: Vector3, angle: float) -> void:
	if b < 0 or absf(angle) < 1e-5:
		return
	var parent := sk.get_bone_parent(b)
	var pb := sk.get_bone_global_pose(parent).basis.orthonormalized() if parent >= 0 else Basis()
	var axis := (pb.inverse() * (sk.global_transform.basis.orthonormalized().inverse() * axis_world)).normalized()
	sk.set_bone_pose_rotation(b, (Quaternion(axis, angle) * sk.get_bone_pose_rotation(b)).normalized())


## Weltlage eines Knochens
func bone_world(sk: Skeleton3D, b: int) -> Vector3:
	return sk.global_transform * sk.get_bone_global_pose(b).origin

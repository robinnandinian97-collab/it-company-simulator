class_name InteractPoint
extends Node3D
## Allgemeiner Bedienpunkt (Phase 9): Text und Aktion als Callables – z. B. Arbeitsbank, Schublade, Hecktür.
## Wird von der Spielfigur über die Gruppe „interactable“ gefunden (interact_point/interact_prompt/interact).

var prompt_cb: Callable
var act_cb: Callable
var reach := 1.6
var alt_prompt_cb: Callable   ## G12: Zweitaktion mit F (z. B. „Personalakte“, „Topologie ansehen“)
var alt_cb: Callable


func interact_point() -> Vector3:
	return global_position


func interact_reach() -> float:
	return reach


func interact_prompt(_player: Node) -> String:
	return str(prompt_cb.call()) if prompt_cb.is_valid() else ""


## Auch mit vollen Händen bedienbar (z. B. Gerät auf die Arbeitsbank legen)
func accepts_drop() -> bool:
	return true


func secondary_prompt() -> String:
	return str(alt_prompt_cb.call()) if alt_prompt_cb.is_valid() and alt_cb.is_valid() else ""


func secondary() -> void:
	if alt_cb.is_valid():
		alt_cb.call()


func interact() -> void:
	if act_cb.is_valid():
		act_cb.call()

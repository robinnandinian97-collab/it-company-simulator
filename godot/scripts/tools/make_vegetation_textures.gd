extends SceneTree
## Erzeugt die Vegetations-Texturen (G6a) als PNG in res://assets/textures/vegetation/ – wiederholbar, Ergebnis ist
## deterministisch. Aufruf: npm run godot -- --headless --script res://scripts/tools/make_vegetation_textures.gd
## Danach importiert Godot die Bilder mit Mipmaps und GPU-Kompression (Einstellungen in den .import-Dateien).


func _init() -> void:
	DirAccess.make_dir_recursive_absolute(ProjectSettings.globalize_path(VegTextures.DIR))
	var failed := false
	for path in [VegTextures.ATLAS_FILE, VegTextures.HEDGE_FILE, VegTextures.BIRCH_FILE]:
		var t0 := Time.get_ticks_msec()
		var img: Image
		match path:
			VegTextures.ATLAS_FILE:
				img = VegTextures.make_atlas()
			VegTextures.HEDGE_FILE:
				img = VegTextures.make_hedge()
			_:
				img = VegTextures.make_birch()
		var err := img.save_png(ProjectSettings.globalize_path(path))
		print("%s: %d×%d in %d ms (%s)" % [path, img.get_width(), img.get_height(), Time.get_ticks_msec() - t0, "ok" if err == OK else error_string(err)])
		failed = failed or err != OK
	quit(1 if failed else 0)

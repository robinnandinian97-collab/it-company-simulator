shader_type spatial;
render_mode unshaded, cull_back;
// Innenräume der Wohnsiedlung (G9) – wie INTERIOR_MATS im Hauptspiel: Schattierung je Fläche steckt in der
// Vertexfarbe, das Raumlicht (an / Tageslicht / dunkel / Fernsehlicht) bzw. die Bildschirmfarbe ist ein
// Instanz-Parameter (linear). Keine Echtzeit-Lichtquellen.

instance uniform vec3 light_col = vec3(0.62, 0.64, 0.66);

void fragment() {
	ALBEDO = COLOR.rgb * light_col;
}

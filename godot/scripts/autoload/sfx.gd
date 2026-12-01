extends Node
## G10 · Audio: Geräusche und Raumklang – Port von src/systems/audio/AudioSystem.ts, ohne Audiodateien.
## Die Klänge werden mit denselben Bausteinen wie im Hauptspiel berechnet (Oszillatoren, Rauschen mit Bandpass,
## Hüllkurven wie Web Audio `exponentialRampToValueAtTime`), aber einmal beim Start in Puffer (AudioStreamWAV)
## gerendert – zufällige Klänge (Schritt, Tippen) in mehreren Varianten. Die Geräuschkulisse (Server-Brummen,
## Lüftung, Fernseher und Musik aus den Wohnungen) sind nahtlose Schleifen, deren Pegel wie im Hauptspiel geregelt
## wird (`update_ambience`, `set_neighbourhood`). Rendern läuft im Hintergrund (WorkerThreadPool).
##
## Busse: Master (Lautstärke aus den Einstellungen, Kompressor wie im Hauptspiel) ← „Effekte“ und „Raumklang“
## (an/aus über die Einstellung „Raumklang“).

signal rendered

const RATE := 22050
const SOUNDS := ["click", "pickup", "place", "drop", "door", "drawer", "beepOk", "beepDeny", "print", "coffee", "notify",
	"success", "doorbell", "startup", "step", "store", "alarm", "cash", "typing", "error", "levelup"]
const VARIANTS := {"step": 6, "typing": 6}
const POOL := 16

var is_ready := false
var ambience_on := true
var streams := {}               ## Name → Array[AudioStreamWAV]
var loops := {}                 ## hum/air/tv/music → AudioStreamWAV
var gains := {"hum": 0.0, "air": 0.0, "tv": 0.0, "music": 0.0}   ## aktuelle (geglättete) Pegel
var targets := {"hum": 0.0, "air": 0.0, "tv": 0.0, "music": 0.0}
var played: Array = []          ## zuletzt gespielte Klänge [Name, Lautstärke] (Tests, höchstens 64)
var render_ms := 0
var _amb_players := {}
var _pool: Array[AudioStreamPlayer] = []
var _next := 0
var _last := {}
var _rng := RandomNumberGenerator.new()
var _amb_fade := 1.0
var _buf := PackedFloat32Array()
var _noise := PackedFloat32Array()


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	_buses()
	for i in POOL:
		var p := AudioStreamPlayer.new()
		p.bus = "Effekte"
		add_child(p)
		_pool.append(p)
	for k in gains:
		var p := AudioStreamPlayer.new()
		p.bus = "Raumklang"
		p.volume_db = -80.0
		add_child(p)
		_amb_players[k] = p
	WorkerThreadPool.add_task(_render_all, true, "Klänge berechnen")


func _buses() -> void:
	if AudioServer.get_bus_index("Effekte") >= 0:
		return
	# Kompressor auf Master wie im Hauptspiel (threshold −14 dB)
	var comp := AudioEffectCompressor.new()
	comp.threshold = -14.0
	comp.ratio = 12.0
	comp.attack_us = 3000.0
	comp.release_ms = 250.0
	AudioServer.add_bus_effect(0, comp)
	for n in ["Effekte", "Raumklang"]:
		AudioServer.add_bus()
		var i := AudioServer.bus_count - 1
		AudioServer.set_bus_name(i, n)
		AudioServer.set_bus_send(i, "Master")


# ------------------------------------------------------------------ Abspielen

## Klang abspielen (Namen wie SoundName in src/core/events.ts); doppelte Auslösung innerhalb 60 ms wird ignoriert
func play(sound: String, volume := 1.0) -> void:
	if not streams.has(sound) or volume <= 0.0:
		return
	var now := Time.get_ticks_msec()
	if sound != "step" and sound != "typing" and now - int(_last.get(sound, -1000)) < 60:
		return
	_last[sound] = now
	var list: Array = streams[sound]
	var p := _pool[_next]
	_next = (_next + 1) % POOL
	p.stream = list[_rng.randi() % list.size()]
	p.volume_db = linear_to_db(clampf(volume, 0.0001, 4.0))
	p.play()
	played.append([sound, volume])
	if played.size() > 64:
		played.pop_front()


## Raumklang an/aus (Einstellung „Raumklang“), weich ein- und ausgeblendet
func set_ambience_enabled(on: bool) -> void:
	ambience_on = on


## Server-Brummen und Lüftung: proximity 0 (weit weg) … 1 (im Serverraum); active=false dämpft (Menü, Fenster)
func update_ambience(proximity: float, active: bool) -> void:
	var f := 1.0 if active else 0.35
	targets.hum = 0.11 * proximity * f
	targets.air = (0.018 + 0.05 * proximity) * f


## Wohnungsgeräusche 0…1 (Fernseher, Musik) – gedämpft durch die Wände
func set_neighbourhood(tv: float, music: float, active: bool) -> void:
	var f := 1.0 if active else 0.3
	targets.tv = 0.07 * clampf(tv, 0.0, 1.0) * f
	targets.music = 0.05 * clampf(music, 0.0, 1.0) * f


func _process(delta: float) -> void:
	if not is_ready:
		return
	# Zeitkonstanten wie setTargetAtTime im Hauptspiel (0,4 s Server/Lüftung, 0,5 s Wohnungen, 0,2 s an/aus)
	_amb_fade = move_toward(_amb_fade, 1.0 if ambience_on else 0.0, delta / 0.6)
	for k in gains:
		var tc := 0.4 if k == "hum" or k == "air" else 0.5
		gains[k] = float(gains[k]) + (float(targets[k]) - float(gains[k])) * (1.0 - exp(-delta / tc))
		var p: AudioStreamPlayer = _amb_players[k]
		var g := float(gains[k]) * _amb_fade
		p.volume_db = linear_to_db(maxf(g, 0.00001))
		if g > 0.0005 and not p.playing:
			p.play(_rng.randf() * (p.stream as AudioStreamWAV).get_length())
		elif g <= 0.0002 and p.playing:
			p.stop()


# ------------------------------------------------------------------ Rendern

func _render_all() -> void:
	var t0 := Time.get_ticks_msec()
	var rng := RandomNumberGenerator.new()
	rng.seed = 4711
	_noise.resize(RATE * 2)
	for i in _noise.size():
		_noise[i] = rng.randf() * 2.0 - 1.0
	var out := {}
	for n: String in SOUNDS:
		var list: Array = []
		for v in int(VARIANTS.get(n, 1)):
			list.append(_render(n, rng))
		out[n] = list
	var amb := {"hum": _loop_hum(), "air": _loop_air(), "tv": _loop_tv(), "music": _loop_music()}
	_finish.call_deferred(out, amb, Time.get_ticks_msec() - t0)


func _finish(out: Dictionary, amb: Dictionary, ms: int) -> void:
	streams = out
	loops = amb
	render_ms = ms
	for k in amb:
		(_amb_players[k] as AudioStreamPlayer).stream = amb[k]
	is_ready = true
	rendered.emit()


func _render(sound: String, rng: RandomNumberGenerator) -> AudioStreamWAV:
	_buf = PackedFloat32Array()
	match sound:
		"click":
			_blip(880, 0.03, 0.12, "square", 0)
		"pickup":
			_sweep(320, 620, 0.09, 0.18, 0)
			_noise_burst(0.05, 2400, 0.08, 0, rng)
		"place":
			_thud(150, 0.12, 0.35, 0)
			_noise_burst(0.04, 1800, 0.08, 0, rng)
		"drop":
			_thud(95, 0.2, 0.5, 0)
			_noise_burst(0.08, 900, 0.15, 0, rng)
		"door":
			_noise_sweep(0.55, 400, 1600, 0.09, 0, rng)
		"drawer":
			_noise_sweep(0.28, 900, 2600, 0.12, 0, rng)
			_thud(220, 0.06, 0.15, 0.24)
		"beepOk":
			_blip(1320, 0.08, 0.14, "sine", 0)
			_blip(1760, 0.1, 0.14, "sine", 0.1)
		"beepDeny":
			_blip(330, 0.18, 0.16, "square", 0)
			_blip(260, 0.22, 0.16, "square", 0.2)
		"print":
			for i in 10:
				_noise_burst(0.07, 1200 + (i % 3) * 400, 0.06, i * 0.11, rng)
			_blip(110, 1.1, 0.05, "sawtooth", 0)
		"coffee":
			_blip(70, 1.2, 0.08, "sawtooth", 0)
			_noise_sweep(1.4, 600, 300, 0.1, 0.2, rng)
		"notify":
			_blip(988, 0.09, 0.07, "sine", 0)
		"success":
			_blip(784, 0.1, 0.09, "sine", 0)
			_blip(988, 0.1, 0.09, "sine", 0.09)
			_blip(1319, 0.18, 0.09, "sine", 0.18)
		"doorbell":
			_blip(659, 0.5, 0.16, "sine", 0)
			_blip(523, 0.8, 0.16, "sine", 0.45)
		"startup":
			for i in 4:
				_blip([523, 659, 784, 1047][i], 0.4, 0.07, "sine", i * 0.12)
		"step":
			_noise_burst(0.06, 500 + rng.randf() * 250, 0.1, 0, rng)
			_thud(80 + rng.randf() * 20, 0.07, 0.12, 0)
		"store":
			_noise_sweep(0.3, 700, 1500, 0.1, 0, rng)
			_thud(120, 0.15, 0.3, 0.25)
		"alarm":
			for i in 3:
				_blip(880, 0.16, 0.11, "square", i * 0.38)
				_blip(660, 0.16, 0.11, "square", i * 0.38 + 0.19)
		"cash":
			_noise_burst(0.04, 3000, 0.1, 0, rng)
			_noise_burst(0.05, 2200, 0.08, 0.07, rng)
			_blip(2093, 0.35, 0.08, "sine", 0.12)
			_blip(2637, 0.4, 0.06, "sine", 0.16)
		"typing":
			_noise_burst(0.025, 2600 + rng.randf() * 1600, 0.07, 0, rng)
			_thud(180 + rng.randf() * 60, 0.02, 0.04, 0)
		"error":
			_blip(220, 0.14, 0.1, "sawtooth", 0)
			_blip(185, 0.2, 0.1, "sawtooth", 0.13)
		"levelup":
			for i in 5:
				_blip([523, 659, 784, 1047, 1319][i], 0.22 + (0.4 if i == 4 else 0.0), 0.08, "triangle", i * 0.09)
	return _wav(_buf, false)


## Hüllkurve wie im Hauptspiel: 0,0001 → peak (exponentiell in min(10 ms, dur/4)) → 0,0001 am Ende
static func _env(t: float, peak: float, dur: float) -> float:
	var a := minf(0.01, dur / 4.0)
	peak = maxf(0.0002, peak)
	if t < a:
		return 0.0001 * pow(peak / 0.0001, t / a)
	if t >= dur:
		return 0.0
	return peak * pow(0.0001 / peak, (t - a) / (dur - a))


func _ensure(end_s: float) -> void:
	var n := int(ceil((end_s + 0.03) * RATE))
	if _buf.size() < n:
		_buf.resize(n)


static func _wave(kind: String, ph: float) -> float:
	var x := ph - floorf(ph)
	match kind:
		"square":
			return 1.0 if x < 0.5 else -1.0
		"sawtooth":
			return 2.0 * x - 1.0
		"triangle":
			return 1.0 - 4.0 * absf(x - 0.5)
	return sin(TAU * x)


func _blip(freq: float, dur: float, peak: float, kind: String, start: float) -> void:
	_ensure(start + dur)
	var s0 := int(start * RATE)
	for i in int(dur * RATE):
		var t := float(i) / RATE
		_buf[s0 + i] += _wave(kind, freq * t) * _env(t, peak, dur)


func _sweep(from: float, to: float, dur: float, peak: float, start: float) -> void:
	_ensure(start + dur)
	var s0 := int(start * RATE)
	var ph := 0.0
	for i in int(dur * RATE):
		var t := float(i) / RATE
		ph += from * pow(to / from, t / dur) / RATE
		_buf[s0 + i] += _wave("triangle", ph) * _env(t, peak, dur)


func _thud(freq: float, dur: float, peak: float, start: float) -> void:
	_ensure(start + dur)
	var s0 := int(start * RATE)
	var ph := 0.0
	for i in int(dur * RATE):
		var t := float(i) / RATE
		ph += freq * pow(0.5, t / dur) / RATE
		_buf[s0 + i] += sin(TAU * ph) * _env(t, peak, dur)


## Biquad nach RBJ (Bandpass mit 0 dB Spitze wie BiquadFilterNode „bandpass“, Tiefpass)
static func _coef(kind: String, freq: float, q: float) -> PackedFloat32Array:
	var w := TAU * clampf(freq, 10.0, RATE * 0.45) / RATE
	var al := sin(w) / (2.0 * q)
	var c := cos(w)
	var a0 := 1.0 + al
	if kind == "lp":
		return PackedFloat32Array([(1.0 - c) / 2.0 / a0, (1.0 - c) / a0, (1.0 - c) / 2.0 / a0, -2.0 * c / a0, (1.0 - al) / a0])
	return PackedFloat32Array([al / a0, 0.0, -al / a0, -2.0 * c / a0, (1.0 - al) / a0])


func _noise_burst(dur: float, freq: float, peak: float, start: float, rng: RandomNumberGenerator) -> void:
	_ensure(start + dur)
	var s0 := int(start * RATE)
	var k := _coef("bp", freq, 0.9)
	var off := rng.randi() % RATE
	var x1 := 0.0; var x2 := 0.0; var y1 := 0.0; var y2 := 0.0
	for i in int(dur * RATE):
		var x := _noise[(off + i) % _noise.size()]
		var y := k[0] * x + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2
		x2 = x1; x1 = x; y2 = y1; y1 = y
		_buf[s0 + i] += y * _env(float(i) / RATE, peak, dur)


func _noise_sweep(dur: float, from: float, to: float, peak: float, start: float, rng: RandomNumberGenerator) -> void:
	_ensure(start + dur)
	var s0 := int(start * RATE)
	var off := rng.randi() % RATE
	var k := PackedFloat32Array()
	var x1 := 0.0; var x2 := 0.0; var y1 := 0.0; var y2 := 0.0
	var a := dur * 0.3
	for i in int(dur * RATE):
		var t := float(i) / RATE
		if i % 32 == 0:
			k = _coef("bp", from * pow(to / from, t / dur), 1.4)
		var x := _noise[(off + i) % _noise.size()]
		var y := k[0] * x + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2
		x2 = x1; x1 = x; y2 = y1; y1 = y
		var g := 0.0001 * pow(peak / 0.0001, t / a) if t < a else peak * pow(0.0001 / peak, (t - a) / (dur - a))
		_buf[s0 + i] += y * g


# ------------------------------------------------------------------ Geräuschkulisse (nahtlose Schleifen)

## Server-Brummen: 50/100/150/523 Hz (1 s – ganzzahlige Perioden, daher nahtlos)
func _loop_hum() -> AudioStreamWAV:
	var b := PackedFloat32Array()
	b.resize(RATE)
	for i in RATE:
		var t := float(i) / RATE
		b[i] = 0.6 * sin(TAU * 50.0 * t) + 0.35 * sin(TAU * 100.0 * t) + 0.15 * sin(TAU * 150.0 * t) + 0.03 * sin(TAU * 523.0 * t)
	return _wav(b, true)


## Filter über zwei Durchläufe laufen lassen, damit der Filterzustand am Schleifenanfang zum Ende passt
static func _filter_loop(src: PackedFloat32Array, k: PackedFloat32Array) -> PackedFloat32Array:
	var out := PackedFloat32Array()
	out.resize(src.size())
	var x1 := 0.0; var x2 := 0.0; var y1 := 0.0; var y2 := 0.0
	for pass_ in 2:
		for i in src.size():
			var x := src[i]
			var y := k[0] * x + k[1] * x1 + k[2] * x2 - k[3] * y1 - k[4] * y2
			x2 = x1; x1 = x; y2 = y1; y1 = y
			out[i] = y
	return out


func _white(n: int, seed_: int) -> PackedFloat32Array:
	var r := RandomNumberGenerator.new()
	r.seed = seed_
	var b := PackedFloat32Array()
	b.resize(n)
	for i in n:
		b[i] = r.randf() * 2.0 - 1.0
	return b


## Lüftungsrauschen: Rauschen, Tiefpass 650 Hz (4 s)
func _loop_air() -> AudioStreamWAV:
	return _wav(_filter_loop(_white(RATE * 4, 11), _coef("lp", 650, 0.7071)), true)


## Fernseher durch die Wand: Sprachband (Bandpass 850 Hz) mit Silbenrhythmus, Tiefpass 1300 Hz (10 s)
func _loop_tv() -> AudioStreamWAV:
	var n := RATE * 10
	var band := _filter_loop(_white(n, 23), _coef("bp", 850, 1.4))
	for i in n:
		var t := float(i) / RATE
		band[i] *= 0.45 + 0.3 * sin(TAU * 3.7 * t) + 0.2 * sin(TAU * 5.3 * t) + 0.15 * sin(TAU * 0.6 * t)
	return _wav(_filter_loop(band, _coef("lp", 1300, 0.7071)), true)


## Musik durch die Wand: Bass und Akkord im Takt (2 Hz), Tiefpass 420 Hz (10 s – alle Frequenzen ganzzahlig)
func _loop_music() -> AudioStreamWAV:
	var n := RATE * 10
	var b := PackedFloat32Array()
	b.resize(n)
	for i in n:
		var t := float(i) / RATE
		var beat := 0.55 + 0.45 * _wave("square", 2.0 * t)
		var v := 0.5 * _wave("square", 55.0 * t) + 0.25 * _wave("square", 82.4 * t) + 0.12 * _wave("triangle", 220.0 * t) \
			+ 0.1 * _wave("triangle", 277.2 * t) + 0.1 * _wave("triangle", 329.6 * t)
		b[i] = v * beat
	return _wav(_filter_loop(b, _coef("lp", 420, 0.7071)), true)


static func _wav(b: PackedFloat32Array, loop: bool) -> AudioStreamWAV:
	var data := PackedByteArray()
	data.resize(b.size() * 2)
	for i in b.size():
		data.encode_s16(i * 2, int(clampf(b[i], -1.0, 1.0) * 32767.0))
	var w := AudioStreamWAV.new()
	w.format = AudioStreamWAV.FORMAT_16_BITS
	w.mix_rate = RATE
	w.stereo = false
	w.data = data
	if loop:
		w.loop_mode = AudioStreamWAV.LOOP_FORWARD
		w.loop_begin = 0
		w.loop_end = b.size()
	return w


## Spitzenpegel eines Klangs (Tests)
static func peak_of(w: AudioStreamWAV) -> float:
	var d := w.data
	var m := 0
	for i in range(0, d.size(), 2):
		m = maxi(m, absi(d.decode_s16(i)))
	return m / 32767.0

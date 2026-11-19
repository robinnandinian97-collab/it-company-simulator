# Startet das Godot-Projekt (godot/) - als Spiel oder mit -Editor im Editor.
# Aufruf: npm run godot   bzw.   npm run godot:editor
# Der Spielkern muss laufen (npm run core), sonst zeigt Godot "Spielkern nicht verbunden".
param([switch]$Editor, [Parameter(ValueFromRemainingArguments = $true)][string[]]$Rest)
$ErrorActionPreference = 'Stop'

$Exe = Join-Path $env:USERPROFILE 'Tools\Godot\Godot_v4.7.2-stable_win64.exe'
if ($env:GODOT_EXE) { $Exe = $env:GODOT_EXE }
if (-not (Test-Path $Exe)) {
    throw "Godot nicht gefunden ($Exe). Zuerst einrichten: npm run godot:setup"
}

$Project = Join-Path (Split-Path -Parent $PSScriptRoot) 'godot'
$GodotArgs = @('--path', $Project)
if ($Editor) { $GodotArgs = @('--editor') + $GodotArgs }
if ($Rest) { $GodotArgs += $Rest }

try {
    $null = Invoke-WebRequest -Uri 'http://127.0.0.1:47811/health' -UseBasicParsing -TimeoutSec 2
} catch {
    Write-Host 'Hinweis: Spielkern antwortet nicht auf Port 47811 - vorher "npm run core" starten.'
}

& $Exe @GodotArgs

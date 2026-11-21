# Richtet Godot 4.7.2 auf diesem PC ein (z. B. am zweiten Rechner zu Hause).
# Godot liegt ausserhalb von OneDrive unter %USERPROFILE%\Tools\Godot - das Projekt selbst bleibt in OneDrive.
# Aufruf: npm run godot:setup
$ErrorActionPreference = 'Stop'

$Version  = '4.7.2'
$ZipName  = "Godot_v$Version-stable_win64.exe.zip"
$Url      = "https://github.com/godotengine/godot/releases/download/$Version-stable/$ZipName"
# Offizielle Pruefsumme aus SHA512-SUMS.txt des Releases 4.7.2-stable
$Sha512   = '83decd58fdf67b9d657958a1ae6bf1929c20785315a81effe245874cdc57acb709bf868e00778a96984338c1b29dafdb453c6847747694621c6ecf5da2259993'
$Target   = Join-Path $env:USERPROFILE 'Tools\Godot'
$Exe      = Join-Path $Target "Godot_v$Version-stable_win64.exe"

if (Test-Path $Exe) {
    Write-Host "Godot $Version ist bereits eingerichtet: $Exe"
    exit 0
}

New-Item -ItemType Directory -Force -Path (Join-Path $Target 'download') | Out-Null
$Zip = Join-Path $Target "download\$ZipName"

if (-not (Test-Path $Zip)) {
    Write-Host "Lade $ZipName (ca. 82 MB) von github.com/godotengine ..."
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -Uri $Url -OutFile $Zip -UseBasicParsing
}

Write-Host 'Pruefe SHA-512 ...'
$Hash = (Get-FileHash -Algorithm SHA512 -Path $Zip).Hash.ToLower()
if ($Hash -ne $Sha512) {
    Remove-Item $Zip -Force
    throw "Pruefsumme stimmt nicht - Download verworfen. Bitte erneut ausfuehren."
}

Expand-Archive -Path $Zip -DestinationPath $Target -Force
if (-not (Test-Path $Exe)) { throw "Entpacken fehlgeschlagen: $Exe fehlt." }
Write-Host "Fertig: $Exe"
Write-Host 'Start: npm run core (Spielkern) und in einem zweiten Terminal npm run godot'

# update-piston-bot.ps1
# Busca la última versión en el manifiesto y, si hay una más nueva, descarga
# el EXE nuevo y el entrenamiento (JSON) para reemplazar los archivos instalados.
param(
    [string]$ManifestUrl = 'https://pistonquarks.store/piston-bot-version.json',
    [string]$InstallDir = ''
)

$ErrorActionPreference = 'Stop'

if (-not $InstallDir) {
    $InstallDir = Split-Path -Parent $MyInvocation.MyCommand.Path
}

$VersionFileName = 'version.txt'
$ExeName = 'PistonBot.exe'
$TrainingFileName = 'piston-empresa.json'

$versionFile = Join-Path $InstallDir $VersionFileName
$localVersion = $null
if (Test-Path $versionFile) { $localVersion = (Get-Content $versionFile -Raw).Trim() }

$manifest = Invoke-RestMethod -Uri $ManifestUrl -Method Get -TimeoutSec 15
$remoteVersion = $manifest.version

if (-not $remoteVersion) { Write-Host 'Sin versión remota'; exit 0 }

function Compare-Semver([string]$a, [string]$b) {
    $pa = $a -split '\.'
    $pb = $b -split '\.'
    $n = [Math]::Max($pa.Count, $pb.Count)
    for ($i = 0; $i -lt $n; $i++) {
        $na = 0; $nb = 0
        if ($i -lt $pa.Count) { $na = [int]$pa[$i] }
        if ($i -lt $pb.Count) { $nb = [int]$pb[$i] }
        if ($na -ne $nb) { return $na - $nb }
    }
    return 0
}

if ($localVersion -and (Compare-Semver $remoteVersion $localVersion) -le 0) {
    Write-Host "Versión local $localVersion >= remota $remoteVersion; no hay actualización."
    exit 0
}

Write-Host "Actualización: $localVersion -> $remoteVersion"

$newExePath = Join-Path $env:TEMP ("PistonBot-" + $remoteVersion + ".exe")
Invoke-WebRequest -Uri $manifest.url -OutFile $newExePath -UseBasicParsing

$currentExe = Join-Path $InstallDir $ExeName
if (Test-Path $currentExe) {
    $oldExe = $currentExe + '.old'
    Move-Item $currentExe -Destination $oldExe -Force
}
Move-Item $newExePath -Destination $currentExe -Force

Set-Content -Path $versionFile -Value $remoteVersion -Encoding ascii

if ($manifest.training) {
    $trainPath = Join-Path $InstallDir $TrainingFileName
    Invoke-WebRequest -Uri $manifest.training -OutFile $trainPath -UseBasicParsing
    Write-Host "Entrenamiento actualizado: $trainPath"
}
if ($manifest.conversational) {
    $zipPath = Join-Path $InstallDir 'motor-conversacional.zip'
    Invoke-WebRequest -Uri $manifest.conversational -OutFile $zipPath -UseBasicParsing
    Write-Host "Datos conversacionales actualizados: $zipPath"
}

Write-Host "Actualización aplicada: $remoteVersion"

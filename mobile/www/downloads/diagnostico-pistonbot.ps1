# diagnostico-pistonbot.ps1 · v1 (solo lectura)
# Revisa estructura, carpetas, puertos, procesos, paneles y EXE de Piston Bot.
# NO borra, NO detiene procesos y NO cambia nada. Guarda un informe en el Escritorio.
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Continue'

$reportPath = Join-Path ([Environment]::GetFolderPath('Desktop')) 'diagnostico-pistonbot.txt'
$lines = New-Object System.Collections.Generic.List[string]
function W($t){ $script:lines.Add([string]$t) }
function Section($t){ W ''; W ('===== ' + $t + ' =====') }
function Safe($block){ try { & $block } catch { W ('  ERROR: ' + $_.Exception.Message) } }

Section 'Sistema'
W ("Equipo: " + $env:COMPUTERNAME + " | Usuario: " + $env:USERNAME)
try { $os = Get-CimInstance Win32_OperatingSystem; W ("Windows: " + $os.Caption + " " + $os.Version) } catch { W 'Windows: no se pudo leer' }
W ("Fecha: " + (Get-Date).ToString('o'))
W ("PowerShell: " + $PSVersionTable.PSVersion)
W ("Escritorio: " + [Environment]::GetFolderPath('Desktop'))

function Get-Listeners {
  $items = @()
  try {
    $conns = Get-NetTCPConnection -State Listen -ErrorAction Stop
    foreach ($c in $conns) { $items += [pscustomobject]@{ Address = [string]$c.LocalAddress; Port = [int]$c.LocalPort; ProcId = [int]$c.OwningProcess } }
  } catch {
    netstat -ano | Select-String 'LISTENING' | ForEach-Object {
      $parts = ($_.Line.Trim() -split '\s+')
      if ($parts.Count -ge 5) {
        $lp = $parts[1]; $i = $lp.LastIndexOf(':')
        if ($i -gt 0) { $items += [pscustomobject]@{ Address = $lp.Substring(0, $i); Port = [int]$lp.Substring($i + 1); ProcId = [int]$parts[4] } }
      }
    }
  }
  return $items
}

function ProcLine($procId) {
  try {
    $p = Get-CimInstance Win32_Process -Filter ("ProcessId=" + $procId) -ErrorAction Stop
    if (-not $p) { return 'proceso no encontrado' }
    return ($p.Name + ' | ' + $p.CommandLine)
  } catch { return ('proceso ' + $procId + ' sin detalle') }
}

function Markers($path, $markers) {
  if (-not (Test-Path -LiteralPath $path)) { return 'NO EXISTE' }
  $t = Get-Content -LiteralPath $path -Raw -ErrorAction SilentlyContinue
  $found = @()
  foreach ($m in $markers) { if ($t -and $t.Contains($m)) { $found += $m } }
  if ($found.Count -eq 0) { return 'ninguno de los marcadores nuevos' }
  return ('SI -> ' + ($found -join ', '))
}

$panelMarkers = @('chat_archive', 'Desconectar', 'Descargar registro', 'nemotron-3-ultra', 'Probar IA')

Section 'Carpeta PistonBot'
$root = Join-Path $env:LOCALAPPDATA 'PistonBot'
W ("Ruta: " + $root + " existe=" + (Test-Path $root))
if (Test-Path $root) {
  Get-ChildItem -LiteralPath $root -Force | ForEach-Object { W ('  ' + $_.Mode + ' ' + $_.Name + '   ' + $_.LastWriteTime) }
  foreach ($f in @('last-instance.json', 'INICIAR_PISTONBOT.cmd', 'ACTUALIZAR_PISTONBOT.cmd')) {
    $p = Join-Path $root $f
    if (Test-Path $p) { Section ('Archivo ' + $f); Get-Content -LiteralPath $p -Raw | ForEach-Object { W ('  ' + ($_ -replace '\r?\n', ' | ')) } }
  }
  $inst = Join-Path $root 'instances'
  if (Test-Path $inst) {
    Get-ChildItem -LiteralPath $inst -Directory | ForEach-Object {
      W ('  Instancia: ' + $_.Name)
      $j = Join-Path $_.FullName 'instance.json'
      if (Test-Path $j) { W ('    instance.json: ' + ((Get-Content -LiteralPath $j -Raw) -replace '\s+', ' ')) }
    }
  }
}

Section 'Claves no secretas del .env (por instalacion)'
$envFiles = @()
if (Test-Path (Join-Path $root 'app\.env')) { $envFiles += (Join-Path $root 'app\.env') }
if (Test-Path (Join-Path $root 'instances')) { Get-ChildItem (Join-Path $root 'instances') -Directory | ForEach-Object { $e = Join-Path $_.FullName 'app\.env'; if (Test-Path $e) { $envFiles += $e } } }
if ($envFiles.Count -eq 0) { W '  no se encontraron .env' }
foreach ($e in $envFiles) {
  W ('  -- ' + $e)
  Get-Content -LiteralPath $e | Where-Object { $_ -match '^(PORT|OPENWA_URL|OPENWA_SESSION|SESSION_SLUG|MOTOR_SERIAL|BOT_PLAN|OWNER_EMAIL)=' } | ForEach-Object { W ('     ' + $_) }
}

Section 'Activacion local (sin clave)'
if (Test-Path (Join-Path $root 'config\activation.json')) {
  $a = Get-Content -LiteralPath (Join-Path $root 'config\activation.json') -Raw | ConvertFrom-Json
  $a.PSObject.Properties | Where-Object { $_.Name -notin @('key', 'keyHint') } | ForEach-Object { W ('  ' + $_.Name + ': ' + ($_.Value | ConvertTo-Json -Compress)) }
}
Get-ChildItem (Join-Path $root 'instances') -Directory -ErrorAction SilentlyContinue | ForEach-Object {
  $c = Join-Path $_.FullName 'config\activation.json'
  if (Test-Path $c) { W ('  -- ' + $c); $a = Get-Content -LiteralPath $c -Raw | ConvertFrom-Json; $a.PSObject.Properties | Where-Object { $_.Name -notin @('key', 'keyHint') } | ForEach-Object { W ('     ' + $_.Name + ': ' + ($_.Value | ConvertTo-Json -Compress)) } }
}

Section 'Puertos en escucha (2013-2025) con proceso'
$listeners = Get-Listeners
$inRange = $listeners | Where-Object { $_.Port -ge 2013 -and $_.Port -le 2025 }
if (@($inRange).Count -eq 0) { W '  nada escuchando en el rango' }
@($inRange) | Sort-Object Port | ForEach-Object { W ("  " + $_.Address + ':' + $_.Port + '  pid=' + $_.ProcId + '  ' + (ProcLine $_.ProcId)) }

Section 'Procesos node / PistonBot / Docker / OpenWA'
foreach ($n in @('node', 'PistonBot', 'docker', 'com.docker.backend', 'wsl')) {
  $procs = Get-Process -Name $n -ErrorAction SilentlyContinue
  if ($procs) {
    W ('  -- ' + $n)
    foreach ($p in $procs) { W ('     pid=' + $p.Id + ' inicio=' + $p.StartTime + '  ' + (ProcLine $p.Id)) }
  }
}

Section 'Panel que responde en cada puerto'
foreach ($l in (@($inRange) | Sort-Object Port)) {
  if ($l.Address -notmatch '127\.0\.0\.1|0\.0\.0\.0|::') { continue }
  foreach ($path in @('/mi-panel', '/admin/public')) {
    try {
      $r = Invoke-WebRequest -Uri ('http://127.0.0.1:' + $l.Port + $path) -UseBasicParsing -TimeoutSec 6
      $html = [string]$r.Content
      W ("  " + $l.Port + $path + " -> HTTP " + $r.StatusCode + "  bytes=" + $html.Length)
      $found = @(); foreach ($m in $panelMarkers) { if ($html.Contains($m)) { $found += $m } }
      W ("     panel servido: " + $(if ($found.Count) { 'SI -> ' + ($found -join ', ') } else { 'sin marcadores nuevos (posible version vieja)' }))
    } catch { W ("  " + $l.Port + $path + " -> SIN RESPUESTA: " + $_.Exception.Message) }
  }
}

Section 'Versiones en disco de cada panel/motor'
$appDirs = @()
if (Test-Path (Join-Path $root 'app')) { $appDirs += (Join-Path $root 'app') }
Get-ChildItem (Join-Path $root 'instances') -Directory -ErrorAction SilentlyContinue | ForEach-Object { $d = Join-Path $_.FullName 'app'; if (Test-Path $d) { $appDirs += $d } }
if ($appDirs.Count -eq 0) { W '  no hay carpetas app' }
foreach ($d in $appDirs) {
  W ('  -- ' + $d)
  $panel = Join-Path $d 'src\panel.html'
  $bridge = Join-Path $d 'src\services\bridgeTest.js'
  W ('     panel.html: existe=' + (Test-Path $panel) + ' ' + $(if (Test-Path $panel) { (Get-Item $panel).LastWriteTime } else { '' }) )
  W ('     marcadores: ' + (Markers $panel $panelMarkers))
  W ('     bridgeTest.js: ' + $(if (Test-Path $bridge) { (Get-Item $bridge).LastWriteTime } else { 'NO EXISTE' }))
  $state = Join-Path $d 'src\bot_state.json'
  if (Test-Path $state) {
    try { $s = Get-Content -LiteralPath $state -Raw | ConvertFrom-Json; W ('     modelos: ' + (($s.models) -join ', ')) } catch { W '     bot_state.json ilegible' }
  }
}

Section 'Accesos directos del escritorio'
$wsh = New-Object -ComObject WScript.Shell
Get-ChildItem ([Environment]::GetFolderPath('Desktop')) -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
  try {
    $sc = $wsh.CreateShortcut($_.FullName)
    if ($_.Name -match 'Piston|Bot' -or $sc.TargetPath -match 'Piston') { W ('  ' + $_.Name + ' -> ' + $sc.TargetPath + ' ' + $sc.Arguments) }
  } catch {}
}

Section 'Instaladores en Programs'
$progs = Join-Path $env:LOCALAPPDATA 'Programs'
Get-ChildItem $progs -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'piston' } | ForEach-Object {
  W ('  -- ' + $_.FullName)
  Get-ChildItem $_.FullName -Recurse -File -ErrorAction SilentlyContinue | Select-Object -First 12 | ForEach-Object { W ('     ' + $_.Name + '  ' + $_.Length + '  ' + $_.LastWriteTime) }
}

Section 'EXE encontrados (hash y version)'
$exes = @()
foreach ($dir in @((Join-Path $env:USERPROFILE 'Downloads'), [Environment]::GetFolderPath('Desktop'), $progs)) {
  Get-ChildItem $dir -Recurse -File -Filter '*.exe' -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'piston|whas|whats|bot' -or $_.DirectoryName -match 'piston' } | ForEach-Object { $exes += $_ }
}
if ($exes.Count -eq 0) { W '  no se encontraron EXE de Piston' }
foreach ($e in ($exes | Sort-Object FullName -Unique)) {
  try { $h = (Get-FileHash -LiteralPath $e.FullName -Algorithm SHA256).Hash } catch { $h = 'sin hash' }
  $vi = $e.VersionInfo
  W ('  -- ' + $e.FullName)
  W ('     bytes=' + $e.Length + '  modificado=' + $e.LastWriteTime + '  sha256=' + $h)
  W ('     version=' + $vi.FileVersion + ' producto=' + $vi.ProductName + ' desc=' + $vi.FileDescription)
}

Section 'Version publicada en el sitio'
try { $m = Invoke-RestMethod 'https://pistonquarks.store/piston-bot-version.json' -TimeoutSec 15; W ('  ' + ($m | ConvertTo-Json -Compress)) } catch { W ('  SIN RESPUESTA: ' + $_.Exception.Message) }

Section 'Resumen rapido'
W ('  Informe completo guardado en: ' + $reportPath)

$text = ($lines -join [Environment]::NewLine)
[IO.File]::WriteAllText($reportPath, $text, (New-Object Text.UTF8Encoding $false))
Write-Output $text
Write-Output ''
Write-Output ('Informe guardado en: ' + $reportPath)

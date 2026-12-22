param(
  [string]$Email='',
  [string]$Phone='',
  [string]$Key='',
  [string]$Plan='Plan 2',
  [string]$PlanId='annual',
  [string]$RepoUrl='https://github.com/pistonquarks-glitch/piston-program.git',
  [string]$InstallDir='',
  [string]$InstanceName='',
  [switch]$NoCleanup,
  [string]$RegisterUrl='https://pistonquarks.store/api/motor/register',
  [string]$ClaimUrl='https://pistonquarks.store/api/license/claim'
)
$ErrorActionPreference='Continue'
function Log($msg,$level='info'){ $ts=(Get-Date).ToString('HH:mm:ss'); Write-Output "[$ts][$level] $msg" }
function Ok($msg){ Log $msg 'ok' }
function Warn($msg){ Log $msg 'warn' }
function Fail($msg){ Log $msg 'error' }

# --- Protocolo de limpieza previa: retirar la instalacion vieja antes de actualizar ---
# Nunca borra: respalda y renombra. No toca la carpeta instances ni last-instance.json.
if (-not $NoCleanup) {
  try {
    $pbRoot = Join-Path $env:LOCALAPPDATA 'PistonBot'
    $legacyApp = Join-Path $pbRoot 'app'
    $legacyCfg = Join-Path $pbRoot 'config'
    if (Test-Path $legacyApp) {
      $legacyPort = 2016
      $legacyEnv = Join-Path $legacyApp '.env'
      if (Test-Path $legacyEnv) {
        $foundPorts = Select-String -LiteralPath $legacyEnv -Pattern '^PORT=(\d+)' | ForEach-Object { [int]$_.Matches[0].Groups[1].Value }
        if ($foundPorts) { $legacyPort = ($foundPorts | Select-Object -Last 1) }
      }
      try {
        $conn = Get-NetTCPConnection -State Listen -LocalPort $legacyPort -ErrorAction SilentlyContinue | Select-Object -First 1
        if ($conn) {
          $oldPid = [int]$conn.OwningProcess
          $oldProc = Get-CimInstance Win32_Process -Filter "ProcessId=$oldPid" -ErrorAction SilentlyContinue
          if ($oldProc -and $oldProc.CommandLine -match 'bridgeTest\.js') {
            Stop-Process -Id $oldPid -Force -ErrorAction SilentlyContinue
            Ok "Servidor viejo detenido (pid $oldPid, puerto $legacyPort)."
          } else { Warn "El puerto $legacyPort lo usa otro proceso; no se detiene." }
        } else { Log "No hay servidor viejo escuchando en el puerto $legacyPort." }
      } catch { Warn "No se pudo revisar el servidor viejo: $($_.Exception.Message)" }

      $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
      $legacyBackup = Join-Path $pbRoot ('legacy-backup-' + $stamp)
      New-Item -ItemType Directory -Force -Path $legacyBackup | Out-Null
      foreach ($rel in @('config', 'app\src\license.json', 'app\data\entrena', 'app\data\sim_conversations.json', 'app\data\training_versions.json')) {
        $src = Join-Path $pbRoot $rel
        if (Test-Path $src) {
          $dst = Join-Path $legacyBackup $rel
          New-Item -ItemType Directory -Force -Path (Split-Path $dst -Parent) | Out-Null
          Copy-Item -LiteralPath $src -Destination $dst -Recurse -Force -ErrorAction SilentlyContinue
        }
      }
      Ok "Respaldo de la instalacion vieja en $legacyBackup"

      try { Rename-Item -LiteralPath $legacyApp -NewName ('app.viejo-' + $stamp) -Force; Ok "Carpeta vieja retirada: app.viejo-$stamp" } catch { Warn "No se pudo renombrar la carpeta app: $($_.Exception.Message)" }
      if (Test-Path $legacyCfg) { try { Rename-Item -LiteralPath $legacyCfg -NewName ('config.viejo-' + $stamp) -Force; Ok "Config vieja retirada: config.viejo-$stamp" } catch { Warn "No se pudo renombrar config: $($_.Exception.Message)" } }
      $legacyStart = Join-Path $pbRoot 'INICIAR_PISTONBOT.cmd'
      if (Test-Path $legacyStart) { Move-Item -LiteralPath $legacyStart -Destination (Join-Path $legacyBackup 'INICIAR_PISTONBOT.cmd') -Force -ErrorAction SilentlyContinue }

      $deskDir = [Environment]::GetFolderPath('Desktop')
      $wshC = New-Object -ComObject WScript.Shell
      Get-ChildItem $deskDir -Filter '*.lnk' -ErrorAction SilentlyContinue | ForEach-Object {
        try {
          $sc = $wshC.CreateShortcut($_.FullName)
          if ($sc.TargetPath -match 'pistonbot-instalador|pistonbot-plan2-instalador|PistonBot-Instalador\.exe|PistonBot-Plan2-Instalador\.exe' -or ($sc.TargetPath -match 'PistonBot\\INICIAR_PISTONBOT\.cmd')) {
            Move-Item -LiteralPath $_.FullName -Destination (Join-Path $legacyBackup $_.Name) -Force
            Ok "Acceso viejo retirado: $($_.Name)"
          }
        } catch {}
      }
      $progsDir = Join-Path $env:LOCALAPPDATA 'Programs'
      if (Test-Path $progsDir) {
        Get-ChildItem $progsDir -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^pistonbot-' } | ForEach-Object { Warn "Instalador viejo detectado: $($_.FullName) (desinstalalo desde Configuracion > Aplicaciones)." }
      }
      Ok "Limpieza previa completa: la instalacion nueva continua en limpio."
    } else { Log "No hay instalacion vieja que limpiar." }
  } catch { Warn "Limpieza previa incompleta: $($_.Exception.Message)" }
} else { Log "Limpieza previa omitida (-NoCleanup)." }

# --- Instancia: cada instalacion tiene su carpeta, puerto y serial ---
$instancesRoot = Join-Path $env:LOCALAPPDATA 'PistonBot\instances'
if (-not $InstanceName -or $InstanceName.Trim() -eq '') { $InstanceName = 'bot-' + (Get-Date -Format 'yyyyMMdd-HHmmss') }
$slug = ($InstanceName.ToLower() -replace '[^a-z0-9\-_]','-')
$instanceDir = Join-Path $instancesRoot $slug
New-Item -ItemType Directory -Force -Path $instanceDir | Out-Null
$instanceFile = Join-Path $instanceDir 'instance.json'
$instance = $null
if (Test-Path $instanceFile) { try { $instance = Get-Content -LiteralPath $instanceFile -Raw | ConvertFrom-Json } catch {} }
if (-not $instance) { $instance = [pscustomobject]@{ id=[Guid]::NewGuid().ToString('n'); name=$InstanceName; createdAt=(Get-Date).ToString('o') } }
$instanceId = [string]$instance.id
if (-not $InstallDir -or $InstallDir.Trim() -eq '') { $InstallDir = Join-Path $instanceDir 'app' }
$configDir = Join-Path $instanceDir 'config'
New-Item -ItemType Directory -Force -Path $configDir | Out-Null
# Puertos ya reservados por otras instancias (aunque esten apagadas)
$usedPorts = @()
Get-ChildItem -Path $instancesRoot -Directory -ErrorAction SilentlyContinue | ForEach-Object {
  $f = Join-Path $_.FullName 'instance.json'
  if (Test-Path $f) { try { $j = Get-Content -LiteralPath $f -Raw | ConvertFrom-Json; if ($j.port) { $usedPorts += [int]$j.port } } catch {} }
}
function Find-FreePort([int]$Start=2016,[int]$End=2099){
  for($p=$Start;$p -le $End;$p++){
    if ($usedPorts -contains $p) { continue }
    $busy=$false
    try { $l=New-Object System.Net.Sockets.TcpListener -ArgumentList $p; $l.Start(); $l.Stop() } catch { $busy=$true }
    if(-not $busy){ return $p }
  }
  return 0
}
$port = 0
if ($instance.port) { try { $l=New-Object System.Net.Sockets.TcpListener -ArgumentList ([int]$instance.port); $l.Start(); $l.Stop(); $port=[int]$instance.port } catch { $port=0 } }
if (-not $port) { $port = Find-FreePort }
if (-not $port) { $port = 2016 }
$instance | Add-Member -NotePropertyName port -NotePropertyValue $port -Force
$instance | Add-Member -NotePropertyName name -NotePropertyValue $InstanceName -Force
($instance | ConvertTo-Json) | Set-Content -LiteralPath $instanceFile -Encoding UTF8
Log "Instancia '$InstanceName' · puerto $port · carpeta $instanceDir"
# Identidad del usuario (correo + numero de WhatsApp) para el registro sellado
if (-not $Email -or $Email.Trim() -eq '') { $Email = Read-Host "Correo del usuario para registrar la instalacion" }
if (-not $Phone -or $Phone.Trim() -eq '') { $Phone = Read-Host "Numero de WhatsApp del usuario (ej. 51930640071)" }
$keyHint = ''
if ($Key -and $Key.Trim().Length -gt 0) { $keyHint = $Key.Substring([Math]::Max(0,$Key.Length-4)) }

Log "Iniciando instalacion de PistonBot $Plan"
# --- Pre-chequeo de virtualizacion/hipervisor (Docker/WSL2 lo necesitan) ---
try {
  $ci = Get-ComputerInfo -Property HyperVRequirementsVirtualizationFirmwareEnabled -ErrorAction SilentlyContinue
  if($ci -and $ci.HyperVRequirementsVirtualizationFirmwareEnabled -eq $false){ Warn "La virtualizacion esta desactivada en BIOS/UEFI: activala (VT-x/AMD-V) o Docker y WSL2 no arrancaran." }
  $bc = bcdedit /enum '{current}' 2>$null | Out-String
  if($bc -match 'hypervisorlaunchtype\s+Off'){
    $esAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
    if($esAdmin){ bcdedit /set hypervisorlaunchtype auto | Out-Null; Warn "hypervisorlaunchtype estaba en Off: se puso en Auto. REINICIA Windows y el motor Docker recien funcionara." }
    else { Warn "hypervisorlaunchtype esta en Off (frecuente tras desinstalar Bitdefender u otro antivirus): abre PowerShell como administrador, ejecuta bcdedit /set hypervisorlaunchtype auto y reinicia." }
  }
} catch { Warn "No se pudo verificar el hipervisor: $($_.Exception.Message)" }
try { Add-MpPreference -ExclusionPath "$env:LOCALAPPDATA\PistonBot" -ErrorAction Stop; Ok "Carpeta PistonBot excluida en Windows Defender." } catch { Warn "No se pudo excluir la carpeta en Defender (puede que otro antivirus este activo): excluye manualmente %LOCALAPPDATA%\PistonBot en tu antivirus (Reason/Bitdefender/etc.), no lo apagues entero." }
Log "Carpeta destino: $InstallDir"
New-Item -ItemType Directory -Force -Path $InstallDir | Out-Null

# --- Node ---
$node = Get-Command node -ErrorAction SilentlyContinue
if(-not $node){
  Warn "Node.js no detectado. Instalando Node.js LTS..."
  $nodeMsi = Join-Path $env:TEMP 'node-lts.msi'
  try {
    Invoke-WebRequest -Uri 'https://nodejs.org/dist/v20.18.0/node-v20.18.0-x64.msi' -OutFile $nodeMsi -UseBasicParsing
    Start-Process msiexec.exe -ArgumentList '/i',"`"$nodeMsi`"",'/qn','/norestart' -Wait
    $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
    Ok "Node.js instalado."
  } catch { Fail "No se pudo instalar Node.js automaticamente: $($_.Exception.Message)"; Fail "Instala Node.js LTS manualmente y vuelve a intentar."; exit 2 }
} else { Ok "Node.js detectado: $($node.Source)" }

# --- Git ---
$git = Get-Command git -ErrorAction SilentlyContinue
if(-not $git){
  Warn "Git no detectado. Instalando Git..."
  $gitExe = Join-Path $env:TEMP 'git-setup.exe'
  try {
    Invoke-WebRequest -Uri 'https://github.com/git-for-windows/git/releases/download/v2.47.0.windows.2/Git-2.47.0.2-64-bit.exe' -OutFile $gitExe -UseBasicParsing
    Start-Process $gitExe -ArgumentList '/VERYSILENT','/NORESTART' -Wait
    $env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [System.Environment]::GetEnvironmentVariable('Path','User')
    Ok "Git instalado."
  } catch { Fail "No se pudo instalar Git automaticamente: $($_.Exception.Message)"; exit 3 }
} else { Ok "Git detectado: $($git.Source)" }

# --- Docker ---
$docker = Get-Command docker -ErrorAction SilentlyContinue
if(-not $docker){
  Warn "Docker no detectado. Instalando Docker Desktop..."
  $dockerExe = Join-Path $env:TEMP 'DockerDesktopInstaller.exe'
  try {
    Invoke-WebRequest -Uri 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe' -OutFile $dockerExe -UseBasicParsing
    Start-Process $dockerExe -ArgumentList 'install','--quiet','--accept-license' -Wait
    Ok "Docker Desktop instalado. Puede requerir reinicio de Windows."
  } catch { Warn "No se pudo instalar Docker automaticamente: $($_.Exception.Message). Instala Docker Desktop manualmente." }
} else { Ok "Docker detectado." }

# --- Huella de dispositivo ---
Log "Generando huella del dispositivo..."
$deviceId = ''
try {
  $cs = Get-CimInstance Win32_ComputerSystemProduct -ErrorAction SilentlyContinue
  $bios = Get-CimInstance Win32_BIOS -ErrorAction SilentlyContinue
  $disk = Get-CimInstance Win32_DiskDrive -ErrorAction SilentlyContinue | Select-Object -First 1
  $raw = "$($cs.UUID)|$($bios.SerialNumber)|$($disk.SerialNumber)|$env:COMPUTERNAME|$instanceId"
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($raw)
  $deviceId = ([BitConverter]::ToString($sha.ComputeHash($bytes))).Replace('-','').ToLower()
  Ok "Huella generada."
} catch { Warn "No se pudo generar huella completa: $($_.Exception.Message)"; $deviceId = [Guid]::NewGuid().ToString('n') }
# Numero de serie de la instalacion (identifica la instalacion, no el equipo)
$serial = 'PB-' + ($deviceId.Substring(0, 8))

# --- Reclamo de clave (solo si se envio clave) ---
if ($Key -and $Key.Trim().Length -gt 0) {
  Log "Verificando clave de instalacion..."
  try {
    $claimBody = @{ key=$Key; deviceHash=$deviceId; email=$Email; phone=$Phone; plan=$Plan } | ConvertTo-Json
    $claim = Invoke-RestMethod -Method Post -Uri $ClaimUrl -ContentType 'application/json; charset=utf-8' -Body $claimBody -TimeoutSec 20
    if ($claim.ok -eq $true) { Ok "Clave de instalacion registrada." } else { Fail "Clave rechazada: $($claim.error)"; exit 5 }
  } catch {
    $msg = $_.Exception.Message
    if ($msg -match '409' -or $msg -match 'clave_ya_usada') { Fail "Esta clave ya fue usada en otro equipo. Solicita una clave nueva."; exit 5 }
    Warn "No se pudo verificar clave en servidor: $msg"
    Warn "Se continuara solo con validacion local."
  }
} else {
  Ok "Instalacion sin clave (modo rapido)."
}

# --- Repo motor (incluido en el EXE o clonado) ---
$repoDir = $InstallDir
$bundledMotor = $false
$zipCandidates = @(
  (Join-Path $PSScriptRoot 'motor-conversacional.zip'),
  (Join-Path (Split-Path $PSScriptRoot -Parent) 'motor-conversacional.zip'),
  (Join-Path $PSScriptRoot '..\motor-conversacional.zip'),
  (Join-Path $env:LOCALAPPDATA 'PistonBot\motor-conversacional.zip')
)
$motorZip = $zipCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if ($motorZip) {
  Log "Motor incluido en el instalador: $motorZip"
  $tmpMotor = Join-Path $env:TEMP ('pistonbot-motor-' + [Guid]::NewGuid().ToString('n'))
  try {
    Expand-Archive -LiteralPath $motorZip -DestinationPath $tmpMotor -Force
    if ((Test-Path (Join-Path $tmpMotor 'src\services\bridgeTest.js')) -and (Test-Path (Join-Path $tmpMotor 'src\panel.html'))) {
      $preserveBak = Join-Path $env:TEMP ('pistonbot-preserve-' + [Guid]::NewGuid().ToString('n'))
      New-Item -ItemType Directory -Force -Path $preserveBak | Out-Null
      foreach ($relPreserve in @('src\bot_directives.json','src\bot_state.json','src\companyFacts.json','data\skills_config.json','data\training_versions.json','data\sim_conversations.json')) {
        $srcPreserve = Join-Path $repoDir $relPreserve
        if (Test-Path $srcPreserve) { $dstPreserve = Join-Path $preserveBak $relPreserve; New-Item -ItemType Directory -Force -Path (Split-Path $dstPreserve -Parent) | Out-Null; Copy-Item -LiteralPath $srcPreserve -Destination $dstPreserve -Force }
      }
      if (Test-Path (Join-Path $repoDir 'data\skills')) { Copy-Item -LiteralPath (Join-Path $repoDir 'data\skills') -Destination (Join-Path $preserveBak 'data\skills') -Recurse -Force }
      if (Test-Path (Join-Path $repoDir 'data\entrena')) { Copy-Item -LiteralPath (Join-Path $repoDir 'data\entrena') -Destination (Join-Path $preserveBak 'data\entrena') -Recurse -Force }
      if (Test-Path (Join-Path $repoDir 'data\entrena_activa.json')) { Copy-Item -LiteralPath (Join-Path $repoDir 'data\entrena_activa.json') -Destination (Join-Path $preserveBak 'data\entrena_activa.json') -Force }
      Get-ChildItem -LiteralPath $tmpMotor -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $repoDir -Recurse -Force }
      foreach ($relPreserve in @('src\bot_directives.json','src\bot_state.json','src\companyFacts.json','data\skills_config.json','data\training_versions.json','data\sim_conversations.json')) {
        $bakPreserve = Join-Path $preserveBak $relPreserve
        if (Test-Path $bakPreserve) { $dstPreserve = Join-Path $repoDir $relPreserve; New-Item -ItemType Directory -Force -Path (Split-Path $dstPreserve -Parent) | Out-Null; Copy-Item -LiteralPath $bakPreserve -Destination $dstPreserve -Force }
      }
      if (Test-Path (Join-Path $preserveBak 'data\skills')) { Copy-Item -LiteralPath (Join-Path $preserveBak 'data\skills') -Destination (Join-Path $repoDir 'data') -Recurse -Force }
      if (Test-Path (Join-Path $preserveBak 'data\entrena')) { Copy-Item -LiteralPath (Join-Path $preserveBak 'data\entrena') -Destination (Join-Path $repoDir 'data') -Recurse -Force }
      if (Test-Path (Join-Path $preserveBak 'data\entrena_activa.json')) { Copy-Item -LiteralPath (Join-Path $preserveBak 'data\entrena_activa.json') -Destination (Join-Path $repoDir 'data') -Force }
      Remove-Item -LiteralPath $preserveBak -Recurse -Force -ErrorAction SilentlyContinue
      $bundledMotor = $true
      Ok "Motor conversacional instalado desde el EXE (sin descargar de GitHub)."
    } else { Warn "El ZIP incluido no tiene la estructura esperada; se usara descarga." }
  } catch { Warn "No se pudo extraer el motor incluido: $($_.Exception.Message)" }
  Remove-Item -LiteralPath $tmpMotor -Recurse -Force -ErrorAction SilentlyContinue
}
if (-not $bundledMotor) {
if(Test-Path (Join-Path $repoDir '.git')){
  Log "Actualizando motor desde GitHub..."
  try { Push-Location $repoDir; git pull --ff-only 2>&1 | ForEach-Object { Log $_ }; Pop-Location; Ok "Motor actualizado." } catch { Pop-Location; Warn "No se pudo actualizar motor: $($_.Exception.Message)" }
} else {
  Log "Descargando motor desde GitHub..."
  $tmp = Join-Path $env:TEMP ('pistonbot-clone-' + [Guid]::NewGuid().ToString('n'))
  try {
    git clone --depth 1 $RepoUrl $tmp 2>&1 | ForEach-Object { Log $_ }
    if(-not (Test-Path (Join-Path $tmp 'package.json'))){ throw 'clone incompleto' }
    Get-ChildItem -LiteralPath $tmp -Force | ForEach-Object { Copy-Item -LiteralPath $_.FullName -Destination $repoDir -Recurse -Force }
    Remove-Item -LiteralPath $tmp -Recurse -Force -ErrorAction SilentlyContinue
    Ok "Motor descargado."
  } catch { Fail "No se pudo descargar motor desde GitHub: $($_.Exception.Message)"; Fail "Verifica acceso al repositorio privado."; exit 4 }
}
}

# --- Carpeta de skills (entrenamiento local del cliente; sobrevive actualizaciones) ---
try {
  New-Item -ItemType Directory -Force -Path (Join-Path $repoDir 'data\skills\ejemplo-atencion') | Out-Null
  $exampleSkill = Join-Path $repoDir 'data\skills\ejemplo-atencion\SKILL.md'
  if (-not (Test-Path $exampleSkill)) {
    $skillText = "---`nname: ejemplo-atencion`ndescription: Ejemplo de skill de atencion: reconoce lo ultimo dicho, una sola pregunta por mensaje, sin corregir la escritura.`n---`n# Skill de ejemplo`nReconoce lo que la persona acaba de decir antes de preguntar lo siguiente. Una sola pregunta por mensaje. Nunca corrijas la escritura de la persona.`n"
    [IO.File]::WriteAllText($exampleSkill, $skillText, (New-Object Text.UTF8Encoding $false))
  }
  Ok "Carpeta de skills lista en data\skills (PC del cliente)."
} catch { Warn "No se pudo preparar la carpeta de skills: $($_.Exception.Message)" }

# --- Dependencias ---
Log "Instalando dependencias del motor..."
try { Push-Location $repoDir; npm install 2>&1 | Select-Object -Last 20 | ForEach-Object { Log $_ }; Pop-Location; Ok "Dependencias instaladas." } catch { Pop-Location; Warn "Error instalando dependencias: $($_.Exception.Message)" }

# --- .env ---
$envFile = Join-Path $repoDir '.env'
if(-not (Test-Path $envFile)){
  $example = Join-Path $repoDir '.env.example'
  if(Test-Path $example){ Copy-Item $example $envFile; Ok ".env creado desde .env.example" } else { [IO.File]::WriteAllText($envFile, "PORT=$port`nOPENWA_URL=http://127.0.0.1:2785`nOPENWA_API_KEY=`nOPENWA_SESSION=pb-$($instanceId.Substring(0,8))`nSESSION_SLUG=pb-$($instanceId.Substring(0,8))`nADMIN_TOKEN=`nOPENROUTER_API_KEY=", (New-Object Text.UTF8Encoding $false)); Ok ".env base creado." }
} else { Ok ".env ya existe." }
try {
  $envContent = Get-Content -LiteralPath $envFile -Raw
  if($envContent -notmatch '(?m)^MOTOR_DEVICE_HASH=.+'){ Add-Content -LiteralPath $envFile -Value "`r`nMOTOR_DEVICE_HASH=$deviceId`r`nMOTOR_REGISTER_URL=https://pistonquarks.store/api/motor/register`r`nMOTOR_STATUS_URL=https://pistonquarks.store/api/motor/status`r`nMOTOR_USAGE_URL=https://pistonquarks.store/api/motor/usage`r`nBOT_PLAN=$Plan`r`nBOT_PLAN_ID=$PlanId`r`nOWNER_EMAIL=$Email`r`nOWNER_PHONE=$Phone" -Encoding UTF8; Ok "MOTOR_DEVICE_HASH + correo/numero guardados en .env" } else { Ok "MOTOR_DEVICE_HASH ya existe en .env" }
  $ec2 = Get-Content -LiteralPath $envFile -Raw
  if($ec2 -match '(?m)^PORT=\d+'){ $ec2 = [regex]::Replace($ec2, '(?m)^PORT=\d+', "PORT=$port", 1); [IO.File]::WriteAllText($envFile, $ec2, (New-Object Text.UTF8Encoding $false)); Ok "Puerto $port guardado en .env" }
  else { Add-Content -LiteralPath $envFile -Value "`r`nPORT=$port" -Encoding UTF8; Ok "Puerto $port guardado en .env" }
  if($ec2 -notmatch '(?m)^OPENWA_SESSION=.+'){ Add-Content -LiteralPath $envFile -Value "OPENWA_SESSION=pb-$($instanceId.Substring(0,8))" -Encoding UTF8 }
  $ec3 = Get-Content -LiteralPath $envFile -Raw
  if($ec3 -notmatch '(?m)^BOT_IDENTITY_MODE='){ Add-Content -LiteralPath $envFile -Value "`r`nBOT_IDENTITY_MODE=client" -Encoding UTF8; Ok "BOT_IDENTITY_MODE=client guardado (el bot representa al negocio del cliente)" }
} catch { Warn "No se pudo escribir MOTOR_DEVICE_HASH en .env" }

# --- Licencia local (clave o prueba gratis 7 dias) ---
try {
  $licDir = Join-Path $repoDir 'src'
  New-Item -ItemType Directory -Force -Path $licDir | Out-Null
  $period = 'TRIAL7'; $days = 7; $exp = (Get-Date).AddDays(7).ToString('o'); $licPlan=$Plan; $licPlanId=$PlanId
  if ($Key -and $Key.Trim().Length -gt 0 -and $Key.StartsWith('PB1.')) {
    try {
      $parts = $Key.Split('.')
      if ($parts.Length -ge 2) {
        $b64 = $parts[1].Replace('-','+').Replace('_','/')
        switch ($b64.Length % 4) { 2 { $b64 += '==' } 3 { $b64 += '=' } }
        $payload = [System.Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($b64)) | ConvertFrom-Json
        if ($payload.plan) { $licPlan = 'Plan ' + [string]$payload.plan }
        if ($payload.planId) { $licPlanId = [string]$payload.planId }
        if ($payload.period) { $period = [string]$payload.period }
        if ($payload.exp) { $exp = [string]$payload.exp; $days = [Math]::Max(0,[int](([DateTimeOffset]::Parse($exp) - [DateTimeOffset]::Now).TotalDays)) }
        Ok "Licencia por clave aplicada ($licPlan, vence $exp)."
      }
    } catch { Fail "La clave no es valida o esta vencida: $($_.Exception.Message)"; exit 6 }
  } else {
    Ok "Prueba gratis activada por 7 dias."
  }
  $licStatus = if($period -eq 'TRIAL7'){ 'trial' } else { 'active' }
  $lic = @{ status=$licStatus; expiresAt=$exp; exp=$exp; period=$period; days=$days; plan=$licPlan; planId=$licPlanId; email=$Email; phone=$Phone; deviceHash=$deviceId; serial=$serial; key=$Key; localActivation=@{ active=$true; status=$licStatus; plan=$licPlan; planId=$licPlanId; period=$period; days=$days; subject=$Phone; deviceHash=$deviceId; serial=$serial; iat=(Get-Date).ToString('o'); exp=$exp; expiresAt=$exp; appliedAt=(Get-Date).ToString('o'); email=$Email; phone=$Phone } } | ConvertTo-Json -Depth 6
  [IO.File]::WriteAllText((Join-Path $licDir 'license.json'), $lic, (New-Object Text.UTF8Encoding $false))
} catch { Warn "No se pudo crear licencia local: $($_.Exception.Message)" }

# --- Guardar activacion local ---
$activation = @{ active=$true; plan=$Plan; planId=$PlanId; email=$Email; phone=$Phone; keyHint=$keyHint; deviceHash=$deviceId; serial=$serial; installedAt=(Get-Date).ToString('o'); repo=$RepoUrl } | ConvertTo-Json
$activation | Set-Content -LiteralPath (Join-Path $configDir 'activation.json') -Encoding UTF8
Ok "Activacion local guardada."

# --- Registro remoto ---
Log "Registrando instalacion..."
try {
  $body = @{ deviceHash=$deviceId; serial=$serial; email=$Email; phone=$Phone; name=$env:COMPUTERNAME; plan=$Plan; planId=$PlanId; keyHint=$keyHint; active=$true; paid=$true; expiresAt=$exp; period=$period; trial=($period -eq 'TRIAL7'); tokens=0; messages=0; conversations=0; appVersion='1.9.0'; hostname=$env:COMPUTERNAME; platform='windows' } | ConvertTo-Json
  $reg = Invoke-RestMethod -Method Post -Uri $RegisterUrl -ContentType 'application/json; charset=utf-8' -Body $body -TimeoutSec 20
  if ($reg -and $reg.serial) {
    $serial = [string]$reg.serial
    Ok "Serial oficial asignado: $serial"
    try {
      $actFile = Join-Path $configDir 'activation.json'
      $actObj = Get-Content -LiteralPath $actFile -Raw | ConvertFrom-Json
      $actObj.serial = $serial
      ($actObj | ConvertTo-Json) | Set-Content -LiteralPath $actFile -Encoding UTF8
    } catch { Warn "No se pudo actualizar activation.json con el serial: $($_.Exception.Message)" }
    try {
      $licFile = Join-Path $repoDir 'src\license.json'
      if (Test-Path $licFile) {
        $licObj = Get-Content -LiteralPath $licFile -Raw | ConvertFrom-Json
        $licObj.serial = $serial
        if ($licObj.localActivation) { $licObj.localActivation.serial = $serial }
        ($licObj | ConvertTo-Json -Depth 6) | Set-Content -LiteralPath $licFile -Encoding UTF8
      }
    } catch { Warn "No se pudo actualizar license.json con el serial: $($_.Exception.Message)" }
    try { Add-Content -LiteralPath (Join-Path $repoDir '.env') -Value "`r`nMOTOR_SERIAL=$serial" -Encoding UTF8 } catch {}
  }
  Ok "Registro enviado."
} catch { Warn "No se pudo enviar registro remoto: $($_.Exception.Message). Queda registro local." }

# --- Acceso directo ---
try {
  $startCmd = Join-Path $instanceDir 'INICIAR_PISTONBOT.cmd'
  "@echo off`nset PORT=$port`ncd /d `"$repoDir`"`nnode src\services\bridgeTest.js`npause" | Set-Content -LiteralPath $startCmd -Encoding ASCII
  $desk = [Environment]::GetFolderPath('Desktop')
  $wsh = New-Object -ComObject WScript.Shell
  $sc = $wsh.CreateShortcut((Join-Path $desk "PistonBot $Plan $($instanceId.Substring(0,6)).lnk"))
  $sc.TargetPath = $startCmd
  $sc.WorkingDirectory = $repoDir
  $sc.Save()
  Ok "Acceso directo creado en escritorio."
} catch { Warn "No se pudo crear acceso directo: $($_.Exception.Message)" }

# --- Version instalada y acceso a actualizaciones del sistema ---
try {
  Set-Content -LiteralPath (Join-Path $InstallDir 'version.txt') -Value '1.9.0' -Encoding ascii
  $updCmd = Join-Path $env:LOCALAPPDATA 'PistonBot\ACTUALIZAR_PISTONBOT.cmd'
  $updLine = "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -Command `"`$m = Invoke-RestMethod 'https://pistonquarks.store/piston-bot-version.json'; `$p = Join-Path `$env:TEMP ('PistonBot-' + `$m.version + '.exe'); Invoke-WebRequest `$m.url -OutFile `$p -UseBasicParsing; Start-Process `$p`"`r`npause"
  [IO.File]::WriteAllText($updCmd, $updLine)
  $deskU = [Environment]::GetFolderPath('Desktop')
  $wshU = New-Object -ComObject WScript.Shell
  $scU = $wshU.CreateShortcut((Join-Path $deskU "Actualizar PistonBot $($instanceId.Substring(0,6)).lnk"))
  $scU.TargetPath = $updCmd
  $scU.Save()
  Ok "Acceso a actualizaciones creado en el escritorio."
} catch { Warn "No se pudo crear el acceso de actualizaciones: $($_.Exception.Message)" }

try {
  New-Item -ItemType Directory -Force -Path (Join-Path $env:LOCALAPPDATA 'PistonBot') | Out-Null
  @{ id=$instanceId; name=$InstanceName; slug=$slug; dir=$InstallDir; port=$port; serial=$serial; plan=$Plan; email=$Email; phone=$Phone; updatedAt=(Get-Date).ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $env:LOCALAPPDATA 'PistonBot\last-instance.json') -Encoding UTF8
} catch { Warn "No se pudo escribir last-instance.json: $($_.Exception.Message)" }

Ok "INSTALACION COMPLETA · Serial: $serial · Puerto: $port"
try {
  $env:PORT = [string]$port
  Start-Process node -ArgumentList 'src\services\bridgeTest.js' -WorkingDirectory $repoDir -WindowStyle Hidden
  Start-Sleep -Seconds 6
  Start-Process "http://127.0.0.1:$port/mi-panel#panel-cuenta"
  Ok "Motor iniciado en puerto $port y panel abierto en el navegador."
} catch { Warn "No se pudo auto-iniciar el motor: $($_.Exception.Message). Ejecuta INICIAR_PISTONBOT.cmd del escritorio." }
Log "Si WhatsApp aun no esta vinculado: en el panel, Cuenta -> Reescanear QR (requiere Docker/OpenWA en 127.0.0.1:2785)."

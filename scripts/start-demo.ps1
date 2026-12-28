<#
.SYNOPSIS
  Starts the document archive demo: PostgreSQL + ClamAV (Docker), the Java API and the Vite web app.
.EXAMPLE
  .\scripts\start-demo.ps1 -JavaHome 'C:\Program Files\Java\jdk-25'
.EXAMPLE
  .\scripts\start-demo.ps1 -ApiOnly   # rebuild and restart only the API, e.g. while Vite is already running
#>
param(
    [string]$JavaHome = $env:JAVA_HOME,
    [switch]$SkipBuild,
    [switch]$NoScanner,
    [switch]$ApiOnly
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$var = Join-Path $root 'var'
New-Item -ItemType Directory -Force $var | Out-Null

function New-Secret {
    $bytes = New-Object byte[] 18
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return ([Convert]::ToBase64String($bytes) -replace '[+/=]', 'x')
}

function New-StorageKey {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    return [Convert]::ToBase64String($bytes)
}

# 1. Secrets live in the ignored .env file; missing values are generated once and never printed.
$envFile = Join-Path $root '.env'
if (-not (Test-Path $envFile)) { New-Item -ItemType File $envFile | Out-Null }
$values = @{}
foreach ($line in Get-Content $envFile) {
    if ($line -match '^\s*([A-Z_]+)\s*=\s*(.*)$') { $values[$Matches[1]] = $Matches[2].Trim().Trim('"').Trim("'") }
}
$demoPassword = $values['CG_DEMO_PASSWORD']
if (-not $demoPassword -or $demoPassword -like 'replace-with*') { $demoPassword = New-Secret }
$wanted = [ordered]@{
    CG_DATABASE_PASSWORD   = $(if ($values['CG_DATABASE_PASSWORD']) { $values['CG_DATABASE_PASSWORD'] } else { New-Secret })
    CG_DEMO_PASSWORD       = $demoPassword
    VITE_DEMO_PASSWORD     = $demoPassword
    SPRING_PROFILES_ACTIVE = 'demo'
    # Encrypts the archive files on disk. Losing it means losing the files, so it goes into every backup.
    CG_STORAGE_KEY         = $(if ($values['CG_STORAGE_KEY']) { $values['CG_STORAGE_KEY'] } else { New-StorageKey })
}
foreach ($key in $wanted.Keys) {
    if ($values[$key] -ne $wanted[$key]) {
        $lines = @(Get-Content $envFile | Where-Object { $_ -notmatch "^\s*$key\s*=" })
        $lines += "$key=$($wanted[$key])"
        [IO.File]::WriteAllLines($envFile, [string[]]$lines, (New-Object System.Text.UTF8Encoding $false))
    }
    [Environment]::SetEnvironmentVariable($key, $wanted[$key], 'Process')
}
# Settings of the AI suggestions (the Gemini API key and, if set, another model) come from .env as they are.
foreach ($key in 'CG_AI_KEY', 'CG_AI_MODEL', 'CG_AI_ENABLED') {
    if ($values[$key]) { [Environment]::SetEnvironmentVariable($key, $values[$key], 'Process') }
}
if (-not $env:CG_AI_KEY) { Write-Host 'Chưa có CG_AI_KEY trong .env: AI không chạy, hệ thống chỉ dùng quy tắc.' }
$env:CG_SCANNER_ENABLED = $(if ($NoScanner) { 'false' } else { 'true' })

# The Vietnamese OCR model (about 7.4 MB) comes from the official Tesseract repository, checked by its SHA-256.
$tessdata = Join-Path $var 'tessdata'
$model = Join-Path $tessdata 'vie.traineddata'
$modelHash = '164D9BED7E5A6444586D39434CC1ADF4DF976CFE23CFFD6468E444C94703640A'
if (-not (Test-Path $model)) {
    New-Item -ItemType Directory -Force $tessdata | Out-Null
    Write-Host 'Đang tải mô hình OCR tiếng Việt (7,4 MB)...'
    $temp = "$model.download"
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/tesseract-ocr/tessdata/raw/4.1.0/vie.traineddata' -OutFile $temp
    if ((Get-FileHash $temp -Algorithm SHA256).Hash -ne $modelHash) { Remove-Item $temp; throw 'OCR model checksum mismatch.' }
    Move-Item $temp $model
}
$env:CG_TESSDATA = $tessdata

# 2. Database and virus scanner.
Push-Location $root
try {
    # Docker reports progress on stderr; with the output redirected, Windows PowerShell would stop on it. The exit code decides.
    $ErrorActionPreference = 'Continue'
    if ($NoScanner) { docker compose up -d postgres 2>&1 | ForEach-Object { Write-Host "$_" } } else { docker compose up -d 2>&1 | ForEach-Object { Write-Host "$_" } }
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE -ne 0) { throw 'docker compose failed. Is Docker Desktop running?' }
} finally { Pop-Location }

# 3. API.
if (-not $JavaHome -or -not (Test-Path (Join-Path $JavaHome 'bin\java.exe'))) {
    throw 'Pass -JavaHome pointing to a JDK 25 folder (it must contain bin\java.exe).'
}
$env:JAVA_HOME = $JavaHome
$api = Join-Path $root 'apps\api'
# Stop a running API first: Windows keeps its jar locked, so the build could not replace it.
$pidFile = Join-Path $var 'api.pid'
if (Test-Path $pidFile) {
    $old = Get-Process -Id (Get-Content $pidFile) -ErrorAction SilentlyContinue
    if ($old -and $old.ProcessName -like 'java*') { Stop-Process -Id $old.Id -Force; $old.WaitForExit(10000) | Out-Null }
}
if (-not $SkipBuild) {
    Push-Location $api
    try {
        # The JDK and Maven print warnings on stderr: let the exit code decide (see the docker step above).
        $ErrorActionPreference = 'Continue'
        & .\mvnw.cmd -B -q -DskipTests clean package 2>&1 | ForEach-Object { Write-Host "$_" }
        $ErrorActionPreference = 'Stop'
        if ($LASTEXITCODE -ne 0) { throw 'Backend build failed.' }
    } finally { Pop-Location }
}
$jar = Get-ChildItem (Join-Path $api 'target') -Filter 'document-archive-api-*.jar' | Select-Object -First 1
$process = Start-Process -FilePath (Join-Path $JavaHome 'bin\java.exe') -WorkingDirectory $api -WindowStyle Hidden -PassThru `
    -ArgumentList '-Duser.timezone=UTC', '-jar', "`"$($jar.FullName)`"" `
    -RedirectStandardOutput (Join-Path $var 'api.log') -RedirectStandardError (Join-Path $var 'api-error.log')
Set-Content -Path $pidFile -Value $process.Id
Write-Host "API đang khởi động (PID $($process.Id)), log: var\api.log"
$ready = $false
for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
    Start-Sleep -Seconds 1
    $ready = Select-String -Path (Join-Path $var 'api.log') -Pattern 'Started DocumentArchiveApplication' -Quiet -ErrorAction SilentlyContinue
    if ($process.HasExited) { throw 'API stopped while starting. See var\api.log.' }
}
if (-not $ready) { throw 'API did not start within 90 seconds. See var\api.log.' }

if ($ApiOnly) { Write-Host 'API đã sẵn sàng tại http://127.0.0.1:8081'; return }

# 4. Web app (Ctrl+C stops it; the API keeps running until stop-demo.ps1).
$web = Join-Path $root 'apps\web'
Push-Location $web
try {
    if (-not (Test-Path 'node_modules')) { npm ci }
    Write-Host ''
    Write-Host 'Mở http://127.0.0.1:5173 và đăng nhập bằng demo.staff, demo.supervisor, demo.staff2, demo.supervisor2 hoặc demo.admin.'
    Write-Host 'Mật khẩu demo nằm trong biến CG_DEMO_PASSWORD của tệp .env.'
    npx vite
} finally { Pop-Location }

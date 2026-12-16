<#
.SYNOPSIS
  Restores a backup made by backup.ps1: replaces the database and puts the stored files back.
.DESCRIPTION
  This REPLACES the current data. The script asks you to type the backup's name to confirm (or pass -Force).
  The files in the backup can only be opened with the CG_STORAGE_KEY they were encrypted with; the script
  refuses to continue when the key in .env does not match, unless the backup includes its key and you pass
  -UseBackupKey (which writes that key into .env).
  Local mode stops the API started by start-demo.ps1 and moves the current files aside instead of deleting them;
  start the demo again afterwards. Docker mode stops and restarts the api container.
.EXAMPLE
  .\scripts\restore.ps1 -From var\backups\20261214-093000
.EXAMPLE
  .\scripts\restore.ps1 -From D:\backups\20261214-093000 -Docker
#>
param(
    [Parameter(Mandatory = $true)][string]$From,
    [switch]$Docker,
    [switch]$UseBackupKey,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$From = (Resolve-Path $From).Path

function Read-EnvValue([string]$name) {
    $file = Join-Path $root '.env'
    if (-not (Test-Path $file)) { return $null }
    foreach ($line in Get-Content $file) {
        if ($line -match "^\s*$name\s*=\s*(.*)$") { return $Matches[1].Trim().Trim('"').Trim("'") }
    }
    return $null
}

function Get-KeyFingerprint([string]$key) {
    if (-not $key) { return $null }
    $sha = [System.Security.Cryptography.SHA256]::Create()
    $hash = $sha.ComputeHash([Text.Encoding]::ASCII.GetBytes($key))
    return (-join ($hash[0..7] | ForEach-Object { $_.ToString('x2') }))
}

function Invoke-Checked([scriptblock]$command, [string]$what) {
    # Docker prints progress on stderr. Windows PowerShell 5.1 turns that into an error that stops the script when the
    # output is redirected (a log file, a scheduled task), so run it with 'Continue' and judge by the exit code only.
    $saved = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try { & $command 2>&1 | ForEach-Object { Write-Host "$_" } } finally { $ErrorActionPreference = $saved }
    if ($LASTEXITCODE -ne 0) { throw "$what failed (exit code $LASTEXITCODE)." }
}

# 1. Check the backup before touching anything.
$manifestFile = Join-Path $From 'manifest.json'
$dump = Join-Path $From 'database.dump'
$files = Join-Path $From 'archive-files'
if (-not (Test-Path $manifestFile) -or -not (Test-Path $dump) -or -not (Test-Path $files)) {
    throw "$From is not a backup made by backup.ps1 (manifest.json, database.dump or archive-files is missing)."
}
$manifest = Get-Content $manifestFile -Raw | ConvertFrom-Json
if ((Get-FileHash $dump -Algorithm SHA256).Hash -ne $manifest.databaseSha256) { throw 'database.dump does not match its checksum: the backup is damaged.' }

$currentKey = Read-EnvValue 'CG_STORAGE_KEY'
if ($manifest.keyFingerprint -and (Get-KeyFingerprint $currentKey) -ne $manifest.keyFingerprint) {
    $backupKeyFile = Join-Path $From 'storage-key.txt'
    if ($UseBackupKey -and (Test-Path $backupKeyFile)) {
        $backupKey = (Get-Content $backupKeyFile -Raw).Trim()
        if ((Get-KeyFingerprint $backupKey) -ne $manifest.keyFingerprint) { throw 'storage-key.txt does not match the manifest.' }
        $envFile = Join-Path $root '.env'
        $lines = @(if (Test-Path $envFile) { Get-Content $envFile | Where-Object { $_ -notmatch '^\s*CG_STORAGE_KEY\s*=' } })
        $lines += "CG_STORAGE_KEY=$backupKey"
        [IO.File]::WriteAllLines($envFile, [string[]]$lines, (New-Object System.Text.UTF8Encoding $false))
        Write-Host 'Đã đặt CG_STORAGE_KEY trong .env theo khóa của bản sao lưu.'
    } else {
        throw 'CG_STORAGE_KEY trong .env khác khóa đã mã hóa bản sao lưu này, nên tệp khôi phục sẽ không mở được. Đặt đúng khóa vào .env (hoặc dùng -UseBackupKey nếu bản sao lưu có kèm khóa) rồi chạy lại.'
    }
}

$name = Split-Path $From -Leaf
Write-Host "Bản sao lưu ${name}: tạo lúc $($manifest.createdAt), $($manifest.files) tệp, phiên bản CSDL $($manifest.schemaVersion)."
Write-Warning 'Khôi phục sẽ THAY THẾ toàn bộ cơ sở dữ liệu hiện tại.'
if (-not $Force) {
    $answer = Read-Host "Gõ $name để xác nhận"
    if ($answer -ne $name) { Write-Host 'Đã hủy.'; exit 1 }
}

# 2. Stop the API so nothing writes while the data is replaced.
if ($Docker) {
    Invoke-Checked { docker compose stop api } 'Stopping the api container'
} else {
    $pidFile = Join-Path $root 'var\api.pid'
    if (Test-Path $pidFile) {
        $api = Get-Process -Id (Get-Content $pidFile) -ErrorAction SilentlyContinue
        if ($api -and $api.ProcessName -like 'java*') { Stop-Process -Id $api.Id -Force; $api.WaitForExit(10000) | Out-Null }
    }
}

# 3. Database: replace every table with the backup's content.
Invoke-Checked { docker compose cp $dump postgres:/tmp/archive-restore.dump } 'Copying the dump into the postgres container'
Invoke-Checked { docker compose exec -T postgres pg_restore --clean --if-exists --no-owner --exit-on-error -U document_archive -d document_archive /tmp/archive-restore.dump } 'pg_restore'
docker compose exec -T postgres rm -f /tmp/archive-restore.dump | Out-Null

# 4. Files.
if ($Docker) {
    Invoke-Checked { docker compose cp "$files/." api:/data/archive-files } 'Copying files into the api container'
    # docker cp writes as root; give the files back to the user the API runs as.
    Invoke-Checked { docker compose run --rm --no-deps --user 0 --entrypoint chown api -R archive /data/archive-files } 'Fixing file ownership'
    Invoke-Checked { docker compose start api } 'Starting the api container'
    Write-Host 'Đã khôi phục. API đang khởi động lại.'
} else {
    $target = Join-Path $root 'var\archive-files'
    if (Test-Path $target) {
        $aside = "$target.truoc-khoi-phuc-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
        Move-Item $target $aside
        Write-Host "Tệp cũ được giữ lại ở $aside (xóa khi đã kiểm tra xong)."
    }
    Copy-Item $files $target -Recurse
    Write-Host 'Đã khôi phục. Chạy lại .\scripts\start-demo.ps1 để mở ứng dụng.'
}

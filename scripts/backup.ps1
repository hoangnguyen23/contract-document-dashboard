<#
.SYNOPSIS
  Backs up the document archive: the PostgreSQL database and every stored file, into one dated folder.
.DESCRIPTION
  The stored files are encrypted with CG_STORAGE_KEY. The key is NOT copied into the backup unless you pass
  -IncludeKey, so a stolen backup cannot be read; keep the key (from .env) somewhere safe and separate.
  The API can keep running: files are only ever added, and pg_dump takes a consistent snapshot.
.EXAMPLE
  .\scripts\backup.ps1                      # demo on this machine (files in var\archive-files)
.EXAMPLE
  .\scripts\backup.ps1 -Docker -Keep 14     # application running with "docker compose --profile app"; keep the 14 newest
#>
param(
    [switch]$Docker,
    [string]$Out,
    [switch]$IncludeKey,
    [int]$Keep = 0
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $Out) { $Out = Join-Path $root 'var\backups' }
Set-Location $root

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

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$target = Join-Path $Out $stamp
New-Item -ItemType Directory -Force $target | Out-Null
Write-Host "Sao lưu vào $target"

# 1. Database: dump inside the container, then copy the file out (piping binary data through PowerShell would corrupt it).
Invoke-Checked { docker compose exec -T postgres pg_dump -U document_archive -d document_archive -Fc -f /tmp/archive-backup.dump } 'pg_dump'
Invoke-Checked { docker compose cp postgres:/tmp/archive-backup.dump (Join-Path $target 'database.dump') } 'Copying the database dump'
docker compose exec -T postgres rm -f /tmp/archive-backup.dump | Out-Null
$schema = (docker compose exec -T postgres psql -U document_archive -d document_archive -tAc 'select max(version::int) from flyway_schema_history where success') | Select-Object -First 1

# 2. Stored files (already encrypted on disk).
$files = Join-Path $target 'archive-files'
if ($Docker) {
    Invoke-Checked { docker compose cp api:/data/archive-files $files } 'Copying files from the api container'
} else {
    $source = Join-Path $root 'var\archive-files'
    if (Test-Path $source) { Copy-Item $source $files -Recurse } else { New-Item -ItemType Directory $files | Out-Null }
}
$stored = @(Get-ChildItem $files -Recurse -File -Filter '*.bin')

# 3. Key (only on request) and a manifest that restore.ps1 checks.
$key = Read-EnvValue 'CG_STORAGE_KEY'
if ($IncludeKey) {
    if (-not $key) { throw 'CG_STORAGE_KEY is not set in .env.' }
    Set-Content -Path (Join-Path $target 'storage-key.txt') -Value $key -Encoding ascii -NoNewline
}
$manifest = [ordered]@{
    createdAt      = (Get-Date).ToString('o')
    mode           = $(if ($Docker) { 'docker' } else { 'local' })
    schemaVersion  = $schema
    files          = $stored.Count
    bytes          = ($stored | Measure-Object Length -Sum).Sum
    databaseSha256 = (Get-FileHash (Join-Path $target 'database.dump') -Algorithm SHA256).Hash
    keyFingerprint = Get-KeyFingerprint $key
    keyIncluded    = [bool]$IncludeKey
}
$manifest | ConvertTo-Json | Set-Content -Path (Join-Path $target 'manifest.json') -Encoding utf8

Write-Host ("Xong: cơ sở dữ liệu và {0} tệp ({1:N1} MB)." -f $stored.Count, ($manifest.bytes / 1MB))
if (-not $key) {
    Write-Warning 'CG_STORAGE_KEY chưa được đặt: các tệp đang được lưu KHÔNG mã hóa.'
} elseif (-not $IncludeKey) {
    Write-Warning 'Bản sao lưu không chứa khóa mã hóa. Hãy cất giữ CG_STORAGE_KEY (trong .env) ở nơi an toàn, tách khỏi bản sao lưu: thiếu khóa thì không mở được tệp.'
}

# 4. Optional retention: keep the newest N backups.
if ($Keep -gt 0) {
    Get-ChildItem $Out -Directory | Where-Object { $_.Name -match '^\d{8}-\d{6}$' } | Sort-Object Name -Descending |
        Select-Object -Skip $Keep | ForEach-Object { Write-Host "Xóa bản sao lưu cũ $($_.Name)"; Remove-Item $_.FullName -Recurse -Force }
}

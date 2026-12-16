<#
.SYNOPSIS
  Replaces everything in the local demo with the prepared sample data: 8 customers, 12 dossiers, each showing a
  different situation (see the list in docs/du-lieu-demo.md).
.DESCRIPTION
  1. Backs up the current database and files (scripts\backup.ps1) into var\backups.
  2. Stops the API, empties the database, moves var\archive-files aside (var\archive-files.cu-<time>).
  3. Rebuilds and starts the API: it recreates the tables, branches and demo users.
  4. Creates the customers, dossiers and documents through the API (apps\web\scripts\demo-data\seed.mjs), so they
     are virus-scanned, encrypted, OCR'd and logged as in real use, and writes sample files to try uploading
     by hand into var\demo-files.
  PostgreSQL and ClamAV must be running (start-demo.ps1 starts them). The web app can keep running.
.EXAMPLE
  .\scripts\reset-demo-data.ps1 -JavaHome 'C:\Program Files\Java\jdk-25'
#>
param(
    [string]$JavaHome = $env:JAVA_HOME,
    [switch]$Force
)
$ErrorActionPreference = 'Stop'
# psql and docker print notices and progress on stderr; with the output redirected, Windows PowerShell would stop on
# them. Each of those commands is judged by its exit code instead.
function Invoke-Psql([string]$sql) {
    $ErrorActionPreference = 'Continue'
    docker compose exec -T postgres psql -v ON_ERROR_STOP=1 -q -U document_archive -d document_archive -c $sql 2>&1 | ForEach-Object { Write-Host "$_" }
}
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
if (-not $JavaHome -or -not (Test-Path (Join-Path $JavaHome 'bin\java.exe'))) { throw 'Pass -JavaHome pointing to a JDK 25 folder.' }
if (-not $Force) {
    $answer = Read-Host 'Toàn bộ dữ liệu demo hiện tại sẽ được thay bằng dữ liệu mẫu (có sao lưu trước). Gõ "co" để tiếp tục'
    if ($answer -ne 'co') { Write-Host 'Đã hủy.'; return }
}

Write-Host '1/4 Sao lưu dữ liệu hiện tại...'
& (Join-Path $PSScriptRoot 'backup.ps1')
if ($LASTEXITCODE) { throw 'Backup failed, nothing was changed.' }

Write-Host '2/4 Dừng API, làm trống cơ sở dữ liệu và kho tệp...'
& (Join-Path $PSScriptRoot 'stop-demo.ps1')
Invoke-Psql 'drop schema public cascade; create schema public;'
if ($LASTEXITCODE) { throw 'Could not empty the database.' }
$files = Join-Path $root 'var\archive-files'
if (Test-Path $files) { Move-Item $files "$files.cu-$(Get-Date -Format 'yyyyMMdd-HHmmss')" }
$tryFiles = Join-Path $root 'var\demo-files'
if (Test-Path $tryFiles) { Remove-Item -Recurse -Force $tryFiles }

Write-Host '3/4 Khởi động lại API...'
& (Join-Path $PSScriptRoot 'start-demo.ps1') -JavaHome $JavaHome -ApiOnly

Write-Host '4/4 Tạo khách hàng, hồ sơ và tài liệu mẫu...'
foreach ($line in Get-Content (Join-Path $root '.env')) {
    if ($line -match '^\s*CG_DEMO_PASSWORD\s*=\s*(.*)$') { $env:CG_DEMO_PASSWORD = $Matches[1].Trim().Trim('"').Trim("'") }
}
$env:JAVA_HOME = $JavaHome
Push-Location (Join-Path $root 'apps\web')
try {
    $ErrorActionPreference = 'Continue'
    node scripts/demo-data/seed.mjs $tryFiles 2>&1 | ForEach-Object { Write-Host "$_" }
    $ErrorActionPreference = 'Stop'
    if ($LASTEXITCODE) { throw 'Seeding failed. See the messages above.' }
} finally { Pop-Location }
# Demo only: move the archiving date of the archived dossier of B01 back 11 years, so that its retention has ended
# and the disposal flow can be shown. The dossiers table is not part of the audit chain, so the check still passes.
Invoke-Psql "update dossiers set archived_at = archived_at - interval '11 years' where status = 'ARCHIVED' and kind = 'BUSINESS' and branch_id = (select id from branches where code = 'B01')"
if ($LASTEXITCODE) { throw 'Could not move the archiving date of the demo dossier.' }
Write-Host 'Xong. Danh sách hồ sơ và tình huống: docs\du-lieu-demo.md. Tệp mẫu để tự thử tải lên: var\demo-files'

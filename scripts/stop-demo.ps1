<#
.SYNOPSIS
  Stops the API started by start-demo.ps1. Add -StopServices to also stop the Docker containers (data is kept).
#>
param([switch]$StopServices)
$root = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $root 'var\api.pid'
if (Test-Path $pidFile) {
    $process = Get-Process -Id (Get-Content $pidFile) -ErrorAction SilentlyContinue
    if ($process -and $process.ProcessName -like 'java*') { Stop-Process -Id $process.Id -Force; Write-Host 'Đã dừng API.' }
    Remove-Item $pidFile
}
if ($StopServices) {
    Push-Location $root
    try { docker compose stop } finally { Pop-Location }
}

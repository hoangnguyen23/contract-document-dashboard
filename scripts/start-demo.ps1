#requires -Version 7.2
[CmdletBinding()]
param(
    [string] $JavaHome = $env:JAVA_HOME,
    [string] $LanAddress = '127.0.0.1',
    [ValidateRange(1024, 65535)] [int] $WebPort = 5173,
    [ValidateRange(1024, 65535)] [int] $ApiPort = 8081,
    [ValidateRange(1024, 65535)] [int] $DatabasePort = 56432,
    [ValidateRange(1024, 65535)] [int] $ScannerPort = 3310,
    [ValidatePattern('^[a-z0-9][a-z0-9_-]*$')] [string] $ComposeProjectName = 'contract-governance',
    [ValidateRange(30, 1800)] [int] $StartupTimeoutSeconds = 360,
    [string] $DemoEnvironmentFile,
    [switch] $LocalAi
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Use this script on the Windows demo computer.' }
$ports = @($WebPort, $ApiPort, $DatabasePort, $ScannerPort)
if (@($ports | Select-Object -Unique).Count -ne $ports.Count) { throw 'Use four distinct demo ports.' }
if (Get-NetTCPConnection -State Listen -LocalPort $WebPort, $ApiPort -ErrorAction SilentlyContinue) {
    throw 'The web or API port is in use. Stop a running project using its own stop script or choose new ports.'
}

$root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
Get-Command node.exe, npm.cmd, docker.exe -ErrorAction Stop | Out-Null
if (-not $DemoEnvironmentFile) {
    $DemoEnvironmentFile = (& (Join-Path $PSScriptRoot 'prepare-android-signing-demo.ps1') -LanAddress $LanAddress `
        -WebPort $WebPort -ApiPort $ApiPort -PassThru).EnvironmentFile
}

$allowed = @('CG_WEB_LAN_HOST', 'CG_WEB_LAN_PORT', 'CG_WEB_TLS_CERT', 'CG_WEB_TLS_KEY', 'CG_WEB_API_HTTPS_ORIGIN',
    'NODE_EXTRA_CA_CERTS', 'SERVER_SSL_ENABLED', 'SERVER_SSL_CERTIFICATE', 'SERVER_SSL_CERTIFICATE_PRIVATE_KEY',
    'CG_SIGNING_PORTAL_ENABLED', 'CG_SIGNING_PORTAL_ORIGIN', 'CG_SIGNING_PORTAL_SECRET',
    'CG_SMARTCA_SANDBOX_ENABLED', 'CG_STAFF_REMINDERS_ENABLED', 'CG_STAFF_REMINDERS_DASHBOARD_ORIGIN')
$settings = @{}
foreach ($line in [IO.File]::ReadAllLines((Resolve-Path -LiteralPath $DemoEnvironmentFile).Path)) {
    if ($line -match '^\s*(#.*)?$') { continue }
    if ($line -cnotmatch '^([A-Z_][A-Z0-9_]*)=(.+)$' -or $allowed -cnotcontains $Matches[1] -or $settings.ContainsKey($Matches[1])) {
        throw 'Invalid demo environment file. Use the file produced by prepare-android-signing-demo.ps1.'
    }
    $settings[$Matches[1]] = $Matches[2]
}
$origin = "https://${LanAddress}:${WebPort}"
if ($settings['CG_WEB_LAN_HOST'] -ne $LanAddress -or ($settings['CG_WEB_LAN_PORT'] ?? '5173') -ne [string] $WebPort -or
    $settings['CG_SIGNING_PORTAL_ORIGIN'] -ne $origin -or $settings['CG_WEB_API_HTTPS_ORIGIN'] -ne "https://127.0.0.1:$ApiPort" -or
    $settings['SERVER_SSL_ENABLED'] -ne 'true' -or $settings['CG_SIGNING_PORTAL_ENABLED'] -ne 'true' -or
    $settings['CG_SMARTCA_SANDBOX_ENABLED'] -ne 'false' -or $settings['CG_STAFF_REMINDERS_ENABLED'] -ne 'false') {
    throw 'The demo environment must match the selected host/ports, enable TLS and leave SmartCA and email disabled.'
}
foreach ($name in 'CG_WEB_TLS_CERT', 'CG_WEB_TLS_KEY', 'NODE_EXTRA_CA_CERTS', 'SERVER_SSL_CERTIFICATE', 'SERVER_SSL_CERTIFICATE_PRIVATE_KEY', 'CG_SIGNING_PORTAL_SECRET') {
    if (-not $settings.ContainsKey($name)) { throw "The demo environment is missing $name." }
}

$previous = @{}
Push-Location $root
try {
    foreach ($name in $settings.Keys) {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name, 'Process')
        [Environment]::SetEnvironmentVariable($name, $settings[$name], 'Process')
    }
    $previous['VITE_WORK_INBOX_AI'] = [Environment]::GetEnvironmentVariable('VITE_WORK_INBOX_AI', 'Process')
    [Environment]::SetEnvironmentVariable('VITE_WORK_INBOX_AI', $(if ($LocalAi) { 'true' } else { 'false' }), 'Process')

    & npm.cmd --prefix apps/web ci
    if ($LASTEXITCODE -ne 0) { throw 'Frontend dependency installation failed.' }
    if ($LocalAi) {
        & node.exe apps/web/scripts/install-work-inbox-ai.mjs
        if ($LASTEXITCODE -ne 0) { throw 'Local AI asset installation failed.' }
    }

    $backend = @{ Demo = $true; JavaHome = $JavaHome; ApiPort = $ApiPort; DatabasePort = $DatabasePort; ScannerPort = $ScannerPort
        ComposeProjectName = $ComposeProjectName; StartupTimeoutSeconds = $StartupTimeoutSeconds }
    & (Join-Path $PSScriptRoot 'start-backend.ps1') @backend

    Write-Host "Demo: $origin"
    Write-Host "Public CA certificate: $(Join-Path (Split-Path -Parent $DemoEnvironmentFile) 'android-demo-ca.crt')"
    Write-Host "Reuse this private environment on later starts: $DemoEnvironmentFile"
    Write-Host 'Enter the demo password privately from the repository .env. Ctrl+C stops Vite. Use scripts/stop-backend.ps1 to stop the Backend.'
    & npm.cmd --prefix apps/web run dev
    if ($LASTEXITCODE -ne 0) { throw 'Vite stopped with an error. The managed Backend can be stopped separately.' }
} finally {
    foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name], 'Process') }
    Pop-Location
}

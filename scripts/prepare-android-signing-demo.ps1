#requires -Version 7.2
[CmdletBinding()]
param(
    [string] $LanAddress = '127.0.0.1',
    [ValidateRange(1024, 65535)] [int] $WebPort = 5173,
    [ValidateRange(1024, 65535)] [int] $ApiPort = 8081,
    [switch] $PassThru
)

$ErrorActionPreference = 'Stop'
if (-not $IsWindows) { throw 'Use this script on the Windows demo computer.' }
$address = [System.Net.IPAddress]::Parse($LanAddress)
if ($address.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork -or $address.ToString() -ne $LanAddress -or
    ($LanAddress -ne '127.0.0.1' -and ($LanAddress -notmatch '^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)' -or
    -not (Get-NetIPAddress -AddressFamily IPv4 -IPAddress $LanAddress -ErrorAction SilentlyContinue)))) {
    throw 'Choose a private IPv4 address currently assigned to this computer.'
}
if ($WebPort -eq $ApiPort) { throw 'Use a different port for the frontend and backend.' }

# Certificates and secrets stay in the current user's private local profile.
$base = Join-Path $env:LOCALAPPDATA 'ContractGovernance/android-demo'
$directory = Join-Path $base ([Guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $directory | Out-Null
$certPath = Join-Path $directory 'demo-server.pem'
$keyPath = Join-Path $directory 'demo-server-key.pem'
$caPath = Join-Path $directory 'demo-ca.pem'
$phoneCertPath = Join-Path $directory 'android-demo-ca.crt'
$settingsPath = Join-Path $directory 'demo.env'

$hash = [System.Security.Cryptography.HashAlgorithmName]::SHA256
$padding = [System.Security.Cryptography.RSASignaturePadding]::Pkcs1
$rootKey = [System.Security.Cryptography.RSA]::Create(3072)
$serverKey = [System.Security.Cryptography.RSA]::Create(2048)
$rootCert = $null
$serverCert = $null
$now = [DateTimeOffset]::UtcNow
try {
    $rootRequest = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Contract Governance Android Demo CA', $rootKey, $hash, $padding)
    $rootRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($true, $true, 0, $true))
    $rootRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('KeyCertSign', $true))
    $rootCert = $rootRequest.CreateSelfSigned($now.AddMinutes(-5), $now.AddDays(14))

    $serverRequest = [System.Security.Cryptography.X509Certificates.CertificateRequest]::new('CN=Contract Governance Android Demo', $serverKey, $hash, $padding)
    $serverRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509BasicConstraintsExtension]::new($false, $false, 0, $true))
    $serverRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509KeyUsageExtension]::new('DigitalSignature, KeyEncipherment', $true))
    $purposes = [System.Security.Cryptography.OidCollection]::new()
    $null = $purposes.Add([System.Security.Cryptography.Oid]::new('1.3.6.1.5.5.7.3.1'))
    $serverRequest.CertificateExtensions.Add([System.Security.Cryptography.X509Certificates.X509EnhancedKeyUsageExtension]::new($purposes, $true))
    $names = [System.Security.Cryptography.X509Certificates.SubjectAlternativeNameBuilder]::new()
    $names.AddIpAddress($address)
    if ($LanAddress -ne '127.0.0.1') { $names.AddIpAddress([System.Net.IPAddress]::Loopback) }
    $names.AddDnsName('localhost')
    $serverRequest.CertificateExtensions.Add($names.Build())
    $serial = [System.Security.Cryptography.RandomNumberGenerator]::GetBytes(16)
    $serverCert = $serverRequest.Create($rootCert, $now.AddMinutes(-4), $now.AddDays(13), $serial)

    [System.IO.File]::WriteAllText($certPath, $serverCert.ExportCertificatePem())
    [System.IO.File]::WriteAllText($keyPath, $serverKey.ExportPkcs8PrivateKeyPem())
    [System.IO.File]::WriteAllText($caPath, $rootCert.ExportCertificatePem())
    [System.IO.File]::WriteAllBytes($phoneCertPath, $rootCert.RawData)
} finally {
    if ($rootCert) { $rootCert.Dispose() }
    if ($serverCert) { $serverCert.Dispose() }
    $serverKey.Dispose()
    $rootKey.Dispose()
}

$origin = "https://${LanAddress}:${WebPort}"
$portalSecret = [Convert]::ToBase64String([System.Security.Cryptography.RandomNumberGenerator]::GetBytes(32))
[System.IO.File]::WriteAllLines($settingsPath, [string[]] @(
    "CG_WEB_LAN_HOST=$LanAddress"
    "CG_WEB_LAN_PORT=$WebPort"
    "CG_WEB_TLS_CERT=$certPath"
    "CG_WEB_TLS_KEY=$keyPath"
    "CG_WEB_API_HTTPS_ORIGIN=https://127.0.0.1:$ApiPort"
    "NODE_EXTRA_CA_CERTS=$caPath"
    'SERVER_SSL_ENABLED=true'
    "SERVER_SSL_CERTIFICATE=$([Uri]::new($certPath).AbsoluteUri)"
    "SERVER_SSL_CERTIFICATE_PRIVATE_KEY=$([Uri]::new($keyPath).AbsoluteUri)"
    'CG_SIGNING_PORTAL_ENABLED=true'
    "CG_SIGNING_PORTAL_ORIGIN=$origin"
    "CG_SIGNING_PORTAL_SECRET=$portalSecret"
    'CG_SMARTCA_SANDBOX_ENABLED=false'
    'CG_STAFF_REMINDERS_ENABLED=false'
    "CG_STAFF_REMINDERS_DASHBOARD_ORIGIN=$origin"
))

if ($PassThru) {
    [PSCustomObject]@{ Origin = $origin; PublicCa = $phoneCertPath; EnvironmentFile = $settingsPath }
} else {
    Write-Output "Portal URL: $origin/signing-portal"
    Write-Output "Public demo CA certificate: $phoneCertPath"
    Write-Output "Private environment file: $settingsPath"
}

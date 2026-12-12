# safe-download.ps1 - download, verify, scan, then release the file to you.
#
# Every file OpenCode or you fetch goes through this: it lands in a quarantine
# folder, is hashed, scanned by Windows Defender, and only moved to the real
# destination when Defender reports it clean.
#
# Usage:
#   .\safe-download.ps1 -Url https://example.com/tool.zip
#   .\safe-download.ps1 -Url https://example.com/tool.zip -Sha256 ABCD... -Destination C:\Users\me\tools
#
# Exit codes: 0 clean and moved, 1 download or hash failure, 2 threat found.

[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Url,
    [string]$Destination = "$env:USERPROFILE\Downloads",
    [string]$Sha256,
    [string]$Quarantine = "$env:LOCALAPPDATA\opencode\quarantine",
    [switch]$KeepInQuarantine
)

$ErrorActionPreference = 'Stop'

function Fail([string]$Message, [int]$Code) {
    Write-Host "FAIL  $Message" -ForegroundColor Red
    exit $Code
}

New-Item -ItemType Directory -Path $Quarantine -Force | Out-Null
$name = [System.IO.Path]::GetFileName(([uri]$Url).AbsolutePath)
if (-not $name) { $name = "download-$(Get-Date -Format yyyyMMddHHmmss).bin" }
$temp = Join-Path $Quarantine $name

Write-Host "1/4  downloading $Url"
try {
    Invoke-WebRequest -Uri $Url -OutFile $temp -UseBasicParsing
} catch {
    Fail "download failed: $($_.Exception.Message)" 1
}
$sizeMb = [math]::Round((Get-Item $temp).Length / 1MB, 2)
Write-Host "     $sizeMb MB -> $temp"

Write-Host "2/4  hashing"
$hash = (Get-FileHash $temp -Algorithm SHA256).Hash
Write-Host "     SHA256 $hash"
if ($Sha256) {
    if ($hash -ne $Sha256.ToUpper()) {
        Remove-Item $temp -Force -ErrorAction SilentlyContinue
        Fail "hash mismatch - deleted. expected $($Sha256.ToUpper())" 1
    }
    Write-Host "     hash matches the published value"
} else {
    Write-Host "     no expected hash supplied - recording it in the manifest"
    "$([DateTime]::UtcNow.ToString('s'))  $hash  $Url" |
        Add-Content (Join-Path $Quarantine 'manifest.txt')
}

Write-Host "3/4  scanning with Windows Defender"
$mp = Join-Path $env:ProgramFiles 'Windows Defender\MpCmdRun.exe'
if (-not (Test-Path $mp)) { Fail "MpCmdRun.exe not found; is Defender installed?" 1 }
& $mp -Scan -ScanType 3 -File $temp -DisableRemediation | Out-Null
$scanExit = $LASTEXITCODE
Write-Host "     scan exit code $scanExit (0 = clean, 2 = threat)"

if ($scanExit -eq 2) {
    Write-Host "4/4  THREAT FOUND - file left quarantined at $temp" -ForegroundColor Red
    Write-Host "     do not open it. Delete it with: Remove-Item '$temp' -Force" -ForegroundColor Red
    exit 2
}
if ($scanExit -ne 0) {
    Fail "scan did not complete cleanly (exit $scanExit) - file left in quarantine" 1
}

Write-Host "4/4  clean"
if ($KeepInQuarantine) {
    Write-Host "     kept in quarantine: $temp"
} else {
    New-Item -ItemType Directory -Path $Destination -Force | Out-Null
    $final = Join-Path $Destination $name
    Move-Item $temp $final -Force
    Write-Host "     moved to $final"
}
exit 0

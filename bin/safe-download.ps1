<#
.SYNOPSIS
  Download a file, verify it, scan it, and only then move it out of quarantine.

.DESCRIPTION
  Pipeline (fast local checks first, nothing uploaded):
    1/6 download    -> %LOCALAPPDATA%\opencode\quarantine
    2/6 sha256      -> optional -Sha256 pin against the publisher's checksum
    3/6 signature   -> Authenticode: who signed it, is the signature intact?
    4/6 reputation  -> VirusTotal if VT_API_KEY exists, else NSRL known-good lookup
    5/6 defender    -> MpCmdRun scan (cloud-assisted, MAPS on)
    6/6 release     -> move to -Destination

  No API key is required. A free VT key is optional and only adds a multi-engine
  verdict; without it the script prints the VT lookup link for a manual check.

  A valid Authenticode signature is the strongest keyless signal: it proves the
  publisher AND that the bytes are unmodified. An unsigned file is not
  automatically bad, so by default it is reported and released; use -RequireSigned
  to hold anything without a valid signature.

.PARAMETER Url            Source URL (official sources only).
.PARAMETER Destination    Where the clean file ends up. Default: Downloads.
.PARAMETER Sha256         Expected hash. Mismatch deletes the file, exit 1.
.PARAMETER VtKey          Optional VirusTotal key. Default: $env:VT_API_KEY.
.PARAMETER RequireVt      Fail (exit 1) when no VirusTotal key is available.
.PARAMETER VtUpload       Upload when VT does not know the hash (<=32 MB).
.PARAMETER RequireSigned  Fail (exit 1) unless the Authenticode signature is Valid.
.PARAMETER NoReputation   Skip the reputation stage entirely.
.PARAMETER NoDefender     Skip the Defender scan (not recommended).
.PARAMETER KeepInQuarantine  Leave the clean file in quarantine.

.OUTPUTS
  0 clean, 1 failure (download/hash/policy/scan error), 2 threat (tampered or flagged).
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Url,
    [string]$Destination = (Join-Path $env:USERPROFILE "Downloads"),
    [string]$Sha256,
    [string]$VtKey = $env:VT_API_KEY,
    [switch]$RequireVt,
    [switch]$VtUpload,
    [switch]$RequireSigned,
    [switch]$NoReputation,
    [switch]$NoDefender,
    [string]$Quarantine = (Join-Path $env:LOCALAPPDATA "opencode\quarantine"),
    [switch]$KeepInQuarantine
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Say([string]$msg) { Write-Host $msg }
function Warn([string]$msg) { Write-Host "      $msg" -ForegroundColor Yellow }
function Fail([string]$msg) { Write-Host "FAIL  $msg" -ForegroundColor Red; exit 1 }
function Threat([string]$msg) { Write-Host "THREAT $msg" -ForegroundColor Red; exit 2 }

# ---------------------------------------------------------------- 1/6 download
New-Item -ItemType Directory -Force -Path $Quarantine | Out-Null

$name = [System.IO.Path]::GetFileName(([uri]$Url).AbsolutePath)
if ([string]::IsNullOrWhiteSpace($name)) {
    $name = "download-{0}.bin" -f (Get-Date -Format "yyyyMMddHHmmss")
}
$temp = Join-Path $Quarantine $name
$partial = "$temp.part"

Say "1/6 download   $Url"
try {
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    Invoke-WebRequest -Uri $Url -OutFile $partial -UseBasicParsing -MaximumRedirection 5 -TimeoutSec 300
    Move-Item -Force $partial $temp
    $sw.Stop()
    $size = (Get-Item $temp).Length
    Say ("               {0:N0} bytes in {1:N1}s" -f $size, $sw.Elapsed.TotalSeconds)
} catch {
    if (Test-Path $partial) { Remove-Item -Force $partial -ErrorAction SilentlyContinue }
    Fail "download failed: $($_.Exception.Message)"
}

# ------------------------------------------------------------------ 2/6 sha256
Say "2/6 sha256"
try {
    $hash = (Get-FileHash -Algorithm SHA256 -Path $temp).Hash
} catch {
    if (Test-Path $temp) {
        Threat "Defender blocked the file on access while hashing - left in $Quarantine"
    }
    Fail "file vanished during hashing: $($_.Exception.Message)"
}
Say "               $hash"

if ($Sha256) {
    if ($hash -ne $Sha256.ToUpperInvariant()) {
        Remove-Item -Force $temp -ErrorAction SilentlyContinue
        Fail "hash mismatch: expected $($Sha256.ToUpperInvariant())"
    }
    Say "               matches the published checksum"
}
Add-Content -Path (Join-Path $Quarantine "manifest.txt") -Value ("{0}  {1}  {2}" -f (Get-Date -Format "o"), $hash, $Url)

# --------------------------------------------------------------- 3/6 signature
Say "3/6 signature"
$signed = $false
$signer = ""

# Authenticode only applies to PE images; anything else is simply "no signature".
$isPe = $false
try {
    $fs = [System.IO.File]::OpenRead($temp)
    $mz = New-Object byte[] 2
    [void]$fs.Read($mz, 0, 2)
    $fs.Close()
    $isPe = ($mz[0] -eq 0x4D -and $mz[1] -eq 0x5A)
} catch { $isPe = $false }

if (-not $isPe) {
    Say "               not a Windows executable - signature does not apply"
}
try {
    $sig = Get-AuthenticodeSignature -FilePath $temp -ErrorAction Stop
    $status = [string]$sig.Status
    if ($status -eq "HashMismatch") {
        Threat "signature does not match the file - the binary was modified after signing"
    }
    if (-not $isPe) {
        # nothing further to say; reported above
    } elseif ($status -eq "Valid") {
        $signed = $true
        $signer = $sig.SignerCertificate.Subject
        $cn = [regex]::Match($signer, "CN=([^,]+)").Groups[1].Value
        Say ("               valid, signed by {0}" -f $(if ($cn) { $cn } else { $signer }))
        $ts = $sig.TimeStamperCertificate
        if ($ts) { Say ("               timestamped {0}" -f ([regex]::Match($ts.Subject, "CN=([^,]+)").Groups[1].Value)) }
    } elseif ($status -eq "NotSigned") {
        Say "               unsigned (no publisher identity)"
    } else {
        Say ("               {0} - signature present but not trusted" -f $status)
        if ($sig.SignerCertificate) {
            Say ("               claimed signer: {0}" -f $sig.SignerCertificate.Subject)
        }
    }
} catch {
    Say "               could not read signature (not a PE file?)"
}

if ($RequireSigned -and -not $signed) {
    Fail "no valid signature and -RequireSigned was set; file left in $Quarantine"
}

# -------------------------------------------------------------- 4/6 reputation
Say "4/6 reputation"
$verdict = -1
$vtLink = "https://www.virustotal.com/gui/file/$hash"

if ($NoReputation) {
    Say "               skipped (-NoReputation)"
} elseif ($VtKey) {
    $cacheFile = Join-Path $Quarantine "vt-cache.json"
    $cache = $null
    if (Test-Path $cacheFile) {
        try { $cache = Get-Content $cacheFile -Raw | ConvertFrom-Json } catch { $cache = $null }
    }
    if (-not $cache) { $cache = New-Object psobject }

    $cached = $null
    if ($cache.PSObject.Properties[$hash]) { $cached = $cache.PSObject.Properties[$hash].Value }
    if ($cached -and $cached.checkedAt -and (((Get-Date) - [datetime]$cached.checkedAt).TotalDays -lt 7)) {
        $verdict = [int]$cached.malicious
        Say ("               VT cached: {0} engine(s) flagged ({1:0.#}d old)" -f $verdict, ((Get-Date) - [datetime]$cached.checkedAt).TotalDays)
    } else {
        $headers = @{ "x-apikey" = $VtKey }
        try {
            $known = Invoke-RestMethod -Uri "https://www.virustotal.com/api/v3/files/$hash" -Headers $headers -TimeoutSec 30
            $stats = $known.data.attributes.last_analysis_stats
            $verdict = [int]$stats.malicious + [int]$stats.suspicious
            $total = $verdict + [int]$stats.undetected + [int]$stats.harmless
            Say ("               VT: {0} of {1} engines flagged" -f $verdict, $total)
            $cache | Add-Member -NotePropertyName $hash -NotePropertyValue ([pscustomobject]@{ malicious = $verdict; checkedAt = (Get-Date).ToString("o"); status = "known" }) -Force
            $cache | ConvertTo-Json -Depth 6 | Set-Content -Path $cacheFile -Encoding UTF8
        } catch {
            $code = 0
            if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
            if ($code -eq 404) {
                Say "               VT has never seen this hash"
                if ($VtUpload -and $size -le 32MB) {
                    $json = & curl.exe -s -X POST "https://www.virustotal.com/api/v3/files" -H "x-apikey: $VtKey" -F "file=@$temp" 2>$null
                    $analysisId = ($json | ConvertFrom-Json).data.id
                    if ($analysisId) {
                        $deadline = (Get-Date).AddSeconds(90)
                        do {
                            Start-Sleep -Seconds 5
                            $a = Invoke-RestMethod -Uri "https://www.virustotal.com/api/v3/analyses/$analysisId" -Headers $headers -TimeoutSec 30
                            $state = $a.data.attributes.status
                        } while ($state -ne "completed" -and (Get-Date) -lt $deadline)
                        $stats = $a.data.attributes.stats
                        $verdict = [int]$stats.malicious + [int]$stats.suspicious
                        Say ("               VT fresh scan: {0} engine(s) flagged" -f $verdict)
                    }
                }
            } elseif ($code -eq 401) {
                Fail "VT rejected the API key (401) - unset VT_API_KEY or fix it"
            } elseif ($code -eq 429) {
                Warn "VT rate limit (4/min free) - skipped"
            } else {
                Warn "VT lookup failed: $($_.Exception.Message)"
            }
        }
    }
} else {
    if ($RequireVt) { Fail "no VirusTotal key: set VT_API_KEY or pass -VtKey" }
    $circl = $null
    try {
        $circl = Invoke-RestMethod -Uri "https://hashlookup.circl.lu/lookup/sha256/$hash" -TimeoutSec 6
    } catch {
        $circl = $null
    }
    if ($circl -and $circl.fileinfo -and $circl.fileinfo.FileName) {
        Say ("               known-good: {0} (NSRL reference set)" -f $circl.fileinfo.FileName)
    } else {
        Say "               no key - no multi-engine verdict"
        Say ("               manual: {0}" -f $vtLink)
    }
}

if ($verdict -gt 0) {
    Threat "VirusTotal: $verdict engine(s) flagged $hash - left in $Quarantine"
}

# ---------------------------------------------------------------- 5/6 defender
Say "5/6 defender"
if ($NoDefender) {
    Say "               skipped (-NoDefender)"
} else {
    $mp = Join-Path $env:ProgramFiles "Windows Defender\MpCmdRun.exe"
    if (-not (Test-Path $mp)) { Fail "MpCmdRun.exe not found" }
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    & $mp -Scan -ScanType 3 -File $temp -DisableRemediation | Out-Null
    $code = $LASTEXITCODE
    $sw.Stop()
    if ($code -eq 2) { Threat "Defender flagged the file - left in $Quarantine" }
    if ($code -ne 0) { Fail "Defender scan error (exit $code)" }
    Say ("               no threats ({0:N1}s)" -f $sw.Elapsed.TotalSeconds)
}

# ----------------------------------------------------------------- 6/6 release
if ($KeepInQuarantine) {
    Say "6/6 clean     kept at $temp (-KeepInQuarantine)"
    exit 0
}

New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$target = Join-Path $Destination $name
Move-Item -Force $temp $target

if ($signed) {
    Say ("6/6 clean     signed {0} -> {1}" -f $cn, $target)
} else {
    Say ("6/6 clean     unsigned -> {0}" -f $target)
    Warn "publisher unverified; hash $hash"
}
exit 0

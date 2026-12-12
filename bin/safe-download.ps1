<#
.SYNOPSIS
  Download a file, hash it, ask VirusTotal, scan with Defender, and only then move it out.

.DESCRIPTION
  Pipeline (fast path first):
    1/5 download      -> %LOCALAPPDATA%\opencode\quarantine
    2/5 sha256        -> optional -Sha256 verification
    3/5 virustotal    -> hash lookup (instant, no upload). Unknown file: upload if -VtUpload and <32 MB.
    4/5 defender      -> MpCmdRun scan
    5/5 release       -> move to -Destination

  VirusTotal needs a free API key in $env:VT_API_KEY (or -VtKey).
  Without a key the step is skipped unless -RequireVt is set.

  Results are cached for 7 days in vt-cache.json keyed by SHA256, so re-checking
  the same file is instant and does not consume the 4/min public quota.

.PARAMETER Url            Source URL (official sources only).
.PARAMETER Destination    Where the clean file ends up. Default: Downloads.
.PARAMETER Sha256         Expected hash. Mismatch deletes the file, exit 1.
.PARAMETER VtKey          API key. Default: $env:VT_API_KEY.
.PARAMETER RequireVt      Fail (exit 1) when no VirusTotal key is available.
.PARAMETER VtUpload       Upload when VT does not know the hash (<=32 MB) and poll the analysis.
.PARAMETER NoDefender     Skip the Defender scan (not recommended).
.PARAMETER KeepInQuarantine  Leave the clean file in quarantine.

.OUTPUTS
  0 clean, 1 failure (download/hash/missing key/scan error), 2 threat.
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)][string]$Url,
  [string]$Destination = (Join-Path $env:USERPROFILE "Downloads"),
  [string]$Sha256,
  [string]$VtKey = $env:VT_API_KEY,
  [switch]$RequireVt,
  [switch]$VtUpload,
  [switch]$NoDefender,
  [string]$Quarantine = (Join-Path $env:LOCALAPPDATA "opencode\quarantine"),
  [switch]$KeepInQuarantine
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

function Say([string]$msg) { Write-Host $msg }
function Fail([string]$msg) { Write-Host "FAIL $msg" -ForegroundColor Red; exit 1 }
function Threat([string]$msg) { Write-Host "THREAT $msg" -ForegroundColor Red; exit 2 }

# ---------- 1/5 download ----------
New-Item -ItemType Directory -Force -Path $Quarantine | Out-Null

$name = [System.IO.Path]::GetFileName(([uri]$Url).AbsolutePath)
if ([string]::IsNullOrWhiteSpace($name)) { $name = "download-{0}.bin" -f (Get-Date -Format "yyyyMMddHHmmss") }
$temp = Join-Path $Quarantine $name
$partial = "$temp.part"

Say "1/5 downloading $Url"
try {
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  Invoke-WebRequest -Uri $Url -OutFile $partial -UseBasicParsing -MaximumRedirection 5 -TimeoutSec 300
  Move-Item -Force $partial $temp
  $sw.Stop()
  $size = (Get-Item $temp).Length
  Say ("    {0:N0} bytes in {1:N1}s" -f $size, $sw.Elapsed.TotalSeconds)
} catch {
  if (Test-Path $partial) { Remove-Item -Force $partial -ErrorAction SilentlyContinue }
  Fail "download failed: $($_.Exception.Message)"
}

# ---------- 2/5 hash ----------
Say "2/5 sha256"
$hash = (Get-FileHash -Algorithm SHA256 -Path $temp).Hash
Say "    $hash"

if ($Sha256) {
  if ($hash -ne $Sha256.ToUpperInvariant()) {
    Remove-Item -Force $temp -ErrorAction SilentlyContinue
    Fail "hash mismatch: expected $($Sha256.ToUpperInvariant())"
  }
  Say "    matches published hash"
}

$manifest = Join-Path $Quarantine "manifest.txt"
Add-Content -Path $manifest -Value ("{0}  {1}  {2}" -f (Get-Date -Format "o"), $hash, $Url)

# ---------- 3/5 VirusTotal ----------
$cacheFile = Join-Path $Quarantine "vt-cache.json"
function Read-Cache {
  if (Test-Path $cacheFile) {
    try { Get-Content $cacheFile -Raw | ConvertFrom-Json } catch { [pscustomobject]@{} }
  } else { [pscustomobject]@{} }
}
function Save-Cache($obj) {
  $obj | ConvertTo-Json -Depth 6 | Set-Content -Path $cacheFile -Encoding UTF8
}

Say "3/5 virustotal"
$vtVerdict = $null
$cache = Read-Cache
$cached = $cache.PSObject.Properties[$hash]
if ($cached -and $cached.Value.checkedAt) {
  $age = (Get-Date) - [datetime]$cached.Value.checkedAt
  if ($age.TotalDays -lt 7) {
    $vtVerdict = [int]$cached.Value.malicious
    Say ("    cached: {0} {1} engine(s) flagged ({2:0.#}d ago)" -f $cached.Value.status, $vtVerdict, $age.TotalDays)
  }
}

if ($null -eq $vtVerdict) {
  if (-not $VtKey) {
    if ($RequireVt) { Fail "VirusTotal key missing: set VT_API_KEY or pass -VtKey" }
    Say "    skipped: no VT key (set VT_API_KEY for automatic checks)"
    Say "    manual: https://www.virustotal.com/gui/file/$hash"
    $vtVerdict = -1
  } else {
    $headers = @{ "x-apikey" = $VtKey }
    try {
      $known = Invoke-RestMethod -Uri "https://www.virustotal.com/api/v3/files/$hash" -Headers $headers -TimeoutSec 30
      $stats = $known.data.attributes.last_analysis_stats
      $bad = [int]$stats.malicious + [int]$stats.suspicious
      $vtVerdict = $bad
      Say ("    {0} engine(s) flagged of {1} (VT known file)" -f $bad, ($bad + [int]$stats.undetected + [int]$stats.harmless))
      $cache | Add-Member -NotePropertyName $hash -NotePropertyValue ([pscustomobject]@{ malicious = $bad; checkedAt = (Get-Date).ToString("o"); status = "known" }) -Force
      Save-Cache $cache
    } catch {
      $code = $null
      if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
      if ($code -eq 404) {
        Say "    VT has never seen this hash"
        if ($VtUpload -and $size -le 32MB) {
          Say "    uploading for analysis (<=32 MB)"
          $json = & curl.exe -s -X POST "https://www.virustotal.com/api/v3/files" -H "x-apikey: $VtKey" -F "file=@$temp" 2>$null
          $analysisId = ($json | ConvertFrom-Json).data.id
          if (-not $analysisId) { Fail "VT upload failed: $json" }
          $deadline = (Get-Date).AddSeconds(90)
          do {
            Start-Sleep -Seconds 5
            $a = Invoke-RestMethod -Uri "https://www.virustotal.com/api/v3/analyses/$analysisId" -Headers $headers -TimeoutSec 30
            $state = $a.data.attributes.status
          } while ($state -ne "completed" -and (Get-Date) -lt $deadline)
          $stats = $a.data.attributes.stats
          $bad = [int]$stats.malicious + [int]$stats.suspicious
          $vtVerdict = $bad
          Say ("    {0} engine(s) flagged (VT fresh analysis, status {1})" -f $bad, $state)
          $cache | Add-Member -NotePropertyName $hash -NotePropertyValue ([pscustomobject]@{ malicious = $bad; checkedAt = (Get-Date).ToString("o"); status = "analyzed" }) -Force
          Save-Cache $cache
        } else {
          Say "    manual: https://www.virustotal.com/gui/file/$hash"
          $vtVerdict = -1
        }
      } elseif ($code -eq 401) {
        Fail "VT rejected the API key (401)"
      } elseif ($code -eq 429) {
        Say "    VT rate limit (4/min free) - retry later"
        $vtVerdict = -1
      } else {
        Say "    VT lookup error: $($_.Exception.Message)"
        $vtVerdict = -1
      }
    }
  }
}

if ($vtVerdict -gt 0) {
  Threat "VirusTotal: $vtVerdict engine(s) flagged $hash - left in $Quarantine"
}

# ---------- 4/5 Defender ----------
Say "4/5 defender"
if ($NoDefender) {
  Say "    skipped (-NoDefender)"
} else {
  $mp = Join-Path $env:ProgramFiles "Windows Defender\MpCmdRun.exe"
  if (-not (Test-Path $mp)) { Fail "MpCmdRun.exe not found" }
  & $mp -Scan -ScanType 3 -File $temp -DisableRemediation | Out-Null
  $code = $LASTEXITCODE
  if ($code -eq 2) { Threat "Defender flagged the file - left in $Quarantine" }
  elseif ($code -ne 0) { Fail "Defender scan error (exit $code)" }
  Say "    no threats"
}

# ---------- 5/5 release ----------
if ($KeepInQuarantine) {
  Say "5/5 clean - kept in $temp (-KeepInQuarantine)"
  exit 0
}

New-Item -ItemType Directory -Force -Path $Destination | Out-Null
$target = Join-Path $Destination $name
Move-Item -Force $temp $target
Say "5/5 clean -> $target"
exit 0

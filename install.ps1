<#
    opencode-workspace-kit — Windows entry point.
    Wraps bin/setup.mjs so it can be run without caring about Node paths.
#>
param(
    [switch]$DryRun,
    [switch]$NoPlugins,
    [switch]$NoMcp,
    [switch]$NoSkills,
    [switch]$VerifyOnly,
    [switch]$SyncSkills
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
    Write-Host "Node.js is required (>= 22). Install from https://nodejs.org" -ForegroundColor Red
    exit 1
}

$argsList = @()
if ($DryRun)    { $argsList += "--dry-run" }
if ($NoPlugins) { $argsList += "--no-plugins" }
if ($NoMcp)     { $argsList += "--no-mcp" }
if ($NoSkills)  { $argsList += "--no-skills" }

if ($VerifyOnly) {
    & node (Join-Path $root "bin\verify.mjs")
    exit $LASTEXITCODE
}

if ($SyncSkills) {
    & node (Join-Path $root "bin\sync-skills.mjs") @argsList
    exit $LASTEXITCODE
}

& node (Join-Path $root "bin\setup.mjs") @argsList
exit $LASTEXITCODE

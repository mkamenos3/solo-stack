# Solo Stack setup for Windows (PowerShell): creates .venv, installs everything, creates .env, renders a demo post.
#   powershell -ExecutionPolicy Bypass -File setup.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (-not (Test-Path ".venv")) {
    if (Get-Command py -ErrorAction SilentlyContinue) { py -3 -m venv .venv }
    elseif (Get-Command python -ErrorAction SilentlyContinue) { python -m venv .venv }
    else { throw "Python 3.10+ is required: https://www.python.org/downloads/" }
}
& ".venv\Scripts\python.exe" solo.py setup
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Write-Host ""
Write-Host "Activate the environment next time with:  .venv\Scripts\Activate.ps1"

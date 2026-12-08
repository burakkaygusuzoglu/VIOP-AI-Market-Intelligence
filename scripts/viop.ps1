<#
.SYNOPSIS
  VIOP Intelligence - local operation helper (Windows PowerShell 5.1+ / PowerShell 7).

.DESCRIPTION
  Thin wrapper around the documented docker compose commands. Nothing here is
  required: every step is also listed in README.md for manual use.

    .\scripts\viop.ps1 setup          Create/complete .env with random passwords (never printed)
    .\scripts\viop.ps1 start          Normal stack   -> http://localhost:5173
    .\scripts\viop.ps1 demo           Research Demo  -> http://localhost:5174 (loads demo data)
    .\scripts\viop.ps1 status         Containers, health and deployment mode of both stacks
    .\scripts\viop.ps1 logs [-Demo]   Follow backend logs
    .\scripts\viop.ps1 stop [-Demo]   Stop a stack; data is kept
    .\scripts\viop.ps1 backup [-Demo] Write backups\<db>-<time>.dump (pg_dump custom format)
    .\scripts\viop.ps1 restore -File backups\x.dump [-Demo]
                                      Restore into a NEW database <db>_restore_<time>;
                                      the live database is never overwritten
    .\scripts\viop.ps1 test           Backend (PostgreSQL) and frontend test suites

  Data is never deleted by this script. `docker compose down -v` (which deletes
  a volume) is deliberately not offered.
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet('setup', 'start', 'demo', 'status', 'logs', 'stop', 'backup', 'restore', 'test')]
  [string]$Command = 'status',
  [switch]$Demo,
  [string]$File
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

function Get-ComposeArgs([bool]$ForDemo) {
  # The leading comma keeps a one-element array an array in Windows PowerShell 5.1.
  if ($ForDemo) { return ,@('compose', '-f', 'docker-compose.demo.yml') }
  return ,@('compose')
}

function Invoke-Docker([string[]]$Arguments) {
  & docker @Arguments
  if ($LASTEXITCODE -ne 0) { throw "docker $($Arguments -join ' ') failed ($LASTEXITCODE)" }
}

function New-Secret {
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return ([Convert]::ToBase64String($bytes)).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Invoke-Setup {
  $secrets = 'POSTGRES_PASSWORD', 'APP_DB_PASSWORD', 'DEMO_POSTGRES_PASSWORD', 'DEMO_APP_DB_PASSWORD'
  if (-not (Test-Path .env)) {
    Copy-Item .env.example .env
    Write-Host 'Created .env from .env.example'
  }
  $lines = [System.Collections.Generic.List[string]](Get-Content .env)
  foreach ($name in $secrets) {
    $index = -1
    for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i] -match "^$name=") { $index = $i } }
    if ($index -lt 0) {
      $lines.Add("$name=$(New-Secret)"); Write-Host "Added $name (random, not shown)"
    } elseif ($lines[$index] -match "^$name=(change-me.*)?$") {
      $lines[$index] = "$name=$(New-Secret)"; Write-Host "Set $name (random, not shown)"
    }
  }
  # UTF-8 without BOM, which docker compose reads reliably.
  [System.IO.File]::WriteAllLines((Join-Path $Root '.env'), $lines, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host '.env is ready. It is git-ignored; never commit it.'
}

function Wait-Healthy([string]$Url) {
  for ($i = 0; $i -lt 60; $i++) {
    try {
      $response = Invoke-WebRequest -UseBasicParsing -Uri $Url -TimeoutSec 3
      if ($response.StatusCode -eq 200) { return }
    } catch { Start-Sleep -Seconds 2 }
  }
  throw "Not healthy: $Url"
}

function Start-Stack([bool]$ForDemo) {
  if (-not (Test-Path .env)) { Invoke-Setup }
  $compose = Get-ComposeArgs $ForDemo
  Write-Host 'Building images and starting the database...'
  Invoke-Docker ($compose + @('build'))
  Invoke-Docker ($compose + @('up', '-d', 'postgres'))
  Write-Host 'Applying migrations as the owner role...'
  Invoke-Docker ($compose + @('--profile', 'tools', 'run', '--rm', 'migrate'))
  Write-Host 'Applying least-privilege runtime role grants...'
  Invoke-Docker ($compose + @('exec', '-T', 'postgres', 'sh', '/docker-entrypoint-initdb.d/20-runtime-role.sh'))
  Invoke-Docker ($compose + @('up', '-d'))
  $port = if ($ForDemo) { 8001 } else { 8000 }
  Wait-Healthy "http://127.0.0.1:$port/api/health/ready"
  if ($ForDemo) {
    Write-Host 'Loading the synthetic demonstration datasets (idempotent)...'
    Invoke-Docker ($compose + @('exec', '-T', 'backend', 'python', '-m', 'app.adapters.demo.seed'))
    Write-Host 'Research Demo ready: http://localhost:5174'
  } else {
    Write-Host 'Normal application ready: http://localhost:5173'
  }
}

function Show-Status {
  foreach ($stack in @(@{ Name = 'normal'; Demo = $false; Port = 8000 }, @{ Name = 'demo'; Demo = $true; Port = 8001 })) {
    Write-Host "== $($stack.Name)"
    $psArgs = (Get-ComposeArgs $stack.Demo) + @('ps', '--format', 'table {{.Name}}\t{{.Status}}')
    & docker @psArgs
    try {
      $mode = (Invoke-RestMethod -Uri "http://127.0.0.1:$($stack.Port)/api/deployment" -TimeoutSec 3).mode
      $ready = (Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$($stack.Port)/api/health/ready" -TimeoutSec 3).StatusCode
      Write-Host "   API :$($stack.Port) ready=$ready mode=$mode"
    } catch { Write-Host "   API :$($stack.Port) not reachable" }
  }
}

function Get-DatabaseOwner([bool]$ForDemo) {
  if ($ForDemo) { return @{ User = 'viop_demo'; Db = 'viop_demo' } }
  return @{ User = 'viop'; Db = 'viop' }
}

function Invoke-Backup([bool]$ForDemo) {
  $owner = Get-DatabaseOwner $ForDemo
  New-Item -ItemType Directory -Force backups | Out-Null
  $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
  $target = "backups/$($owner.Db)-$stamp.dump"
  $compose = Get-ComposeArgs $ForDemo
  Invoke-Docker ($compose + @('exec', '-T', 'postgres', 'pg_dump', '-U', $owner.User, '-d', $owner.Db, '-Fc', '-f', "/tmp/backup.dump"))
  $psArgs = $compose + @('ps', '-q', 'postgres')
  $container = (& docker @psArgs).Trim()
  Invoke-Docker @('cp', "${container}:/tmp/backup.dump", $target)
  Invoke-Docker ($compose + @('exec', '-T', 'postgres', 'rm', '-f', '/tmp/backup.dump'))
  Write-Host "Backup written: $target"
}

function Invoke-Restore([bool]$ForDemo, [string]$DumpFile) {
  if (-not $DumpFile -or -not (Test-Path $DumpFile)) { throw 'restore needs -File <path to a .dump>' }
  $owner = Get-DatabaseOwner $ForDemo
  $restored = "$($owner.Db)_restore_$(Get-Date -Format 'yyyyMMddHHmmss')"
  $compose = Get-ComposeArgs $ForDemo
  $psArgs = $compose + @('ps', '-q', 'postgres')
  $container = (& docker @psArgs).Trim()
  Invoke-Docker @('cp', $DumpFile, "${container}:/tmp/restore.dump")
  Invoke-Docker ($compose + @('exec', '-T', 'postgres', 'createdb', '-U', $owner.User, $restored))
  Invoke-Docker ($compose + @('exec', '-T', 'postgres', 'pg_restore', '-U', $owner.User, '-d', $restored, '--no-owner', '/tmp/restore.dump'))
  Invoke-Docker ($compose + @('exec', '-T', 'postgres', 'rm', '-f', '/tmp/restore.dump'))
  Write-Host "Restored into NEW database '$restored'. The live database was not touched."
  Write-Host 'Inspect it with: docker compose exec postgres psql -U <owner> -d' $restored
}

function Invoke-Tests {
  # Integration tests TRUNCATE their database, so they will only touch a
  # disposable, explicitly authorized test database (backend/tests/db_safety.py).
  # State the target here instead of inheriting whatever the shell holds.
  if (-not (Test-Path .env)) { throw '.env is missing: run .\scripts\viop.ps1 setup first' }
  $password = ((Get-Content .env) | Where-Object { $_ -match '^POSTGRES_PASSWORD=' } | Select-Object -First 1) -replace '^POSTGRES_PASSWORD=', ''
  if (-not $password) { throw 'POSTGRES_PASSWORD is not set in .env' }
  # The normal stack publishes PostgreSQL on loopback :5432 and must be running.
  $saved = @{}
  foreach ($name in 'DATABASE_URL', 'POSTGRES_HOST', 'POSTGRES_PORT', 'POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'APP_ENV', 'RESEARCH_DEMO_ENABLED') {
    $saved[$name] = [Environment]::GetEnvironmentVariable($name)
  }
  Push-Location backend
  try {
    $env:DATABASE_URL = $null
    $env:POSTGRES_HOST = 'localhost'; $env:POSTGRES_PORT = '5432'; $env:POSTGRES_USER = 'viop'
    $env:POSTGRES_PASSWORD = $password; $env:POSTGRES_DB = 'viop_test'
    $env:APP_ENV = 'test'; $env:RESEARCH_DEMO_ENABLED = 'false'
    # Create the disposable database if it does not exist yet (never touches `viop`).
    $exists = & docker compose -f ..\docker-compose.yml exec -T postgres psql -U viop -d postgres -At -c "select 1 from pg_database where datname='viop_test'"
    if (-not $exists) {
      Invoke-Docker @('compose', '-f', '..\docker-compose.yml', 'exec', '-T', 'postgres', 'createdb', '-U', 'viop', 'viop_test')
    }
    & .\.venv\Scripts\python.exe -m tests.db_safety authorize
    if ($LASTEXITCODE -ne 0) { throw 'could not authorize the test database' }
    & .\.venv\Scripts\python.exe -m pytest -q
    if ($LASTEXITCODE -ne 0) { throw 'backend tests failed' }
  } finally {
    Pop-Location
    foreach ($name in $saved.Keys) { [Environment]::SetEnvironmentVariable($name, $saved[$name]) }
  }
  Push-Location frontend
  try { & npm test; if ($LASTEXITCODE -ne 0) { throw 'frontend tests failed' } } finally { Pop-Location }
}

switch ($Command) {
  'setup' { Invoke-Setup }
  'start' { Start-Stack $false }
  'demo' { Start-Stack $true }
  'status' { Show-Status }
  'logs' { $logArgs = (Get-ComposeArgs $Demo.IsPresent) + @('logs', '-f', '--tail', '100', 'backend'); & docker @logArgs }
  'stop' { Invoke-Docker ((Get-ComposeArgs $Demo.IsPresent) + @('down')) }
  'backup' { Invoke-Backup $Demo.IsPresent }
  'restore' { Invoke-Restore $Demo.IsPresent $File }
  'test' { Invoke-Tests }
}

<#
.SYNOPSIS
  1-click helper to build, verify, and publish Fundi-Sena Docker images
  (pkmombasa/fundi-sena:latest and pkmombasa/fundi-sena:1.0.0) to Docker Hub.

.EXAMPLE
  .\scripts\publish-docker.ps1
  .\scripts\publish-docker.ps1 -Version 1.0.0 -SkipLogin
#>

[CmdletBinding()]
param(
    [string]$DockerUser = "pkmombasa",
    [string]$Repository = "pkmombasa/fundi-sena",
    [string]$Version = "1.0.0",
    [int]$SmokeTestPort = 8089,
    [switch]$SkipLogin,
    [switch]$SkipSmokeTest
)

$ErrorActionPreference = "Stop"

$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
Push-Location $RepoRoot

try {
    Write-Host "=== [1/5] Checking Docker daemon ===" -ForegroundColor Cyan
    $null = docker info 2>&1
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Docker daemon is not running or unreachable." -ForegroundColor Red
        Write-Host "Start Docker Desktop first (if WSL2 is unresponsive, run 'wsl --shutdown' or reboot Windows, then open Docker Desktop)." -ForegroundColor Yellow
        exit 1
    }
    $serverVer = docker info --format "{{.ServerVersion}}"
    Write-Host "Docker Engine ready (v$serverVer)." -ForegroundColor Green

    if (-not $SkipLogin) {
        Write-Host "=== [2/5] Logging in to Docker Hub ($DockerUser) ===" -ForegroundColor Cyan
        docker login -u $DockerUser
        if ($LASTEXITCODE -ne 0) {
            throw "Docker Hub login failed."
        }
    } else {
        Write-Host "=== [2/5] Skipping Docker Hub login (-SkipLogin) ===" -ForegroundColor DarkGray
    }

    $LatestTag = "${Repository}:latest"
    $VersionTag = "${Repository}:${Version}"

    Write-Host "=== [3/5] Building $LatestTag and $VersionTag ===" -ForegroundColor Cyan
    docker build -t $LatestTag -t $VersionTag .
    if ($LASTEXITCODE -ne 0) {
        throw "docker build failed."
    }

    if (-not $SkipSmokeTest) {
        Write-Host "=== [4/5] Verifying container on http://127.0.0.1:$SmokeTestPort ===" -ForegroundColor Cyan
        $containerName = "fundi-sena-smoke-$PID"
        $started = $false
        try {
            $null = docker run -d --rm --name $containerName -p "${SmokeTestPort}:80" $LatestTag
            if ($LASTEXITCODE -ne 0) {
                throw "Failed to start smoke-test container."
            }
            $started = $true
            Start-Sleep -Seconds 2

            $health = Invoke-WebRequest -Uri "http://127.0.0.1:${SmokeTestPort}/healthz" -UseBasicParsing -TimeoutSec 10
            $root = Invoke-WebRequest -Uri "http://127.0.0.1:${SmokeTestPort}/" -UseBasicParsing -TimeoutSec 10

            if ($health.StatusCode -ne 200 -or $root.StatusCode -ne 200) {
                throw "Unexpected status codes: /healthz=$($health.StatusCode), /=$($root.StatusCode)"
            }
            Write-Host "Smoke test passed: /healthz=200, /=200." -ForegroundColor Green
        } finally {
            if ($started) {
                $null = docker rm -f $containerName 2>&1
            }
        }
    } else {
        Write-Host "=== [4/5] Skipping smoke test (-SkipSmokeTest) ===" -ForegroundColor DarkGray
    }

    Write-Host "=== [5/5] Pushing $LatestTag and $VersionTag to Docker Hub ===" -ForegroundColor Cyan
    docker push $LatestTag
    if ($LASTEXITCODE -ne 0) {
        throw "docker push $LatestTag failed."
    }
    docker push $VersionTag
    if ($LASTEXITCODE -ne 0) {
        throw "docker push $VersionTag failed."
    }

    Write-Host ""
    Write-Host "Published successfully:" -ForegroundColor Green
    Write-Host "  - $LatestTag" -ForegroundColor Green
    Write-Host "  - $VersionTag" -ForegroundColor Green
} finally {
    Pop-Location
}

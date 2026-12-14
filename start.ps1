$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $RootDir "backend"
$WebDir = Join-Path $RootDir "web"
$ExtensionDir = Join-Path $RootDir "extension"
$ExtensionDist = Join-Path $ExtensionDir "dist"
$ExtensionManifest = Join-Path $ExtensionDist "manifest.json"
$VenvDir = Join-Path $BackendDir ".venv"
$VenvPython = Join-Path $VenvDir "Scripts\python.exe"
$VenvActivate = Join-Path $VenvDir "Scripts\Activate.ps1"
$RequirementsFile = Join-Path $BackendDir "requirements.txt"

Write-Host "=== NutriShield Local Launcher ===" -ForegroundColor Green

# 1. Ensure Python virtual environment exists in /backend/.venv and dependencies are installed
if (-not (Test-Path $VenvPython)) {
    Write-Host "[Backend] Creating Python virtual environment in /backend/.venv..." -ForegroundColor Yellow
    python -m venv $VenvDir
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to create Python virtual environment."
    }
}

Write-Host "[Backend] Checking Python dependencies..." -ForegroundColor DarkGray
$depCheck = & $VenvPython -c "import fastapi, uvicorn, sqlalchemy, bcrypt, jwt, PIL, httpx" 2>$null
if ($LASTEXITCODE -ne 0) {
    Write-Host "[Backend] Installing missing packages from /backend/requirements.txt..." -ForegroundColor Yellow
    & $VenvPython -m pip install --upgrade pip
    & $VenvPython -m pip install -r $RequirementsFile
    if ($LASTEXITCODE -ne 0) {
        throw "Backend dependency installation failed with exit code $LASTEXITCODE"
    }
}

# 2. Ensure /web dependencies exist
if (-not (Test-Path (Join-Path $WebDir "node_modules"))) {
    Write-Host "[Web] node_modules not found. Installing dependencies..." -ForegroundColor Yellow
    Push-Location $WebDir
    try {
        npm install
        if ($LASTEXITCODE -ne 0) {
            throw "Web npm install failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        Pop-Location
    }
}

# 3. Build Chrome MV3 extension if dist/manifest.json is missing
if (-not (Test-Path $ExtensionManifest)) {
    Write-Host "[Extension] dist/ not found. Building Chrome MV3 extension bundle..." -ForegroundColor Yellow
    Push-Location $ExtensionDir
    try {
        if (-not (Test-Path (Join-Path $ExtensionDir "node_modules"))) {
            npm install
            if ($LASTEXITCODE -ne 0) {
                throw "Extension npm install failed with exit code $LASTEXITCODE"
            }
        }
        npm run build
        if ($LASTEXITCODE -ne 0) {
            throw "Extension build failed with exit code $LASTEXITCODE"
        }
    }
    finally {
        Pop-Location
    }
} else {
    Write-Host "[Extension] Found existing /extension/dist bundle." -ForegroundColor DarkGray
}

# 4. Launch FastAPI backend in a dedicated PowerShell window
$BackendCmd = "Set-Location '$BackendDir'; & '$VenvActivate'; python -m uvicorn main:app --reload --port 8000"
Start-Process powershell -ArgumentList "-NoExit", "-Command", $BackendCmd | Out-Null

# 5. Launch Vite discovery hub & profile portal in a second PowerShell window
$WebCmd = "Set-Location '$WebDir'; npm run dev -- --port 5173"
Start-Process powershell -ArgumentList "-NoExit", "-Command", $WebCmd | Out-Null

Write-Host ""
Write-Host "Services started in dedicated windows:" -ForegroundColor Green
Write-Host "  Backend API & Swagger Docs : http://localhost:8000/docs"
Write-Host "  Discovery Hub & Catalog    : http://localhost:5173/"
Write-Host "  Storefront Catalog         : http://localhost:5173/store"
Write-Host "  Back-of-Pack OCR Scanner   : http://localhost:5173/scanner"
Write-Host "  Health Profile Portal      : http://localhost:5173/profile"
Write-Host ""
Write-Host "Chrome Extension (MV3) Setup:" -ForegroundColor Cyan
Write-Host "  1. Open chrome://extensions in Google Chrome"
Write-Host "  2. Enable 'Developer mode' (top-right toggle)"
Write-Host "  3. Click 'Load unpacked' and select: $ExtensionDist"
Write-Host ""

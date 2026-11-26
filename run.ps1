$ErrorActionPreference = "Stop"

Write-Host "Starting Kaveri Snacks Order-to-Audit ERP..." -ForegroundColor Cyan

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backendDir = Join-Path $root "backend"
$frontendDir = Join-Path $root "frontend"

Write-Host "[1/3] Seeding Section 5 benchmark master data (if empty)..." -ForegroundColor Yellow
Push-Location $backendDir
uv run python -m app.seed
Pop-Location

Write-Host "[2/3] Launching FastAPI backend on http://127.0.0.1:8000 ..." -ForegroundColor Green
$backendProc = Start-Process -FilePath "uv" -ArgumentList "run", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000" -WorkingDirectory $backendDir -PassThru -NoNewWindow

Write-Host "[3/3] Launching Vite frontend on http://127.0.0.1:5173 ..." -ForegroundColor Green
Write-Host "Press Ctrl+C to stop." -ForegroundColor Gray

try {
    Push-Location $frontendDir
    npm run dev
} finally {
    Pop-Location
    if ($backendProc -and !$backendProc.HasExited) {
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
}

@echo off
setlocal
rem SDCL launcher start script (dev mode)
rem NOTE: keep this file ASCII-only to avoid GBK encoding problems.

set "PATH=%USERPROFILE%\.cargo\bin;D:\downloads\node-global;D:\;%PATH%"
cd /d "%~dp0"

rem WORKAROUND (2026-10-30): on this machine the WebView2 browser process dies
rem the instant it starts (window stays completely black, Crashpad writes
rem "ProcessType=browser ... ModuleName=msedge.dll SubCode=0x80000003" dumps).
rem Most likely the local security software hooks Chromium's sandbox; running
rem the webview with --no-sandbox brings it back. DEV-ONLY hack: delete the
rem next line once the WebView2 runtime (156.0.4314.50) has been repaired.
set "WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--no-sandbox"

echo ============================================
echo   SDCL - starting in dev mode
echo   a window will open in a few seconds
echo ============================================
echo.

rem tauri.conf.json pins devUrl to http://localhost:3000, so the Next dev server
rem must own that port. A leftover dev server makes "pnpm dev" abort with
rem "Another next dev server is already running" and the whole launch fails.
set "STALE_PID="
for /f "tokens=5" %%p in ('netstat -ano ^| findstr ":3000" ^| findstr "LISTENING"') do if not defined STALE_PID set "STALE_PID=%%p"

if defined STALE_PID (
  tasklist /FI "PID eq %STALE_PID%" /NH | findstr /i "node.exe" >nul
  if errorlevel 1 (
    echo [ERROR] Port 3000 is used by another program ^(PID %STALE_PID%^).
    echo [ERROR] SDCL needs port 3000. Please close it and run this file again.
    echo.
    pause
    exit /b 1
  )
  echo [INFO] Stopping stale dev server on port 3000 ^(PID %STALE_PID%^)...
  taskkill /PID %STALE_PID% /F >nul 2>&1
  rem give the OS a moment to release the socket (ping is always available,
  rem unlike timeout which git-bash users may shadow with the unix binary)
  ping -n 2 127.0.0.1 >nul
)

set "DEV_LOG=%~dp0sdcl-dev.log"
echo [INFO] SDCL dev log will be saved to:
echo        %DEV_LOG%
echo.
rem run through a pipe so the log file is written AND live output is shown.
rem PowerShell 5.1 renders native stderr from "2>&1" as red ErrorRecords
rem (cargo/next print almost everything on stderr), so convert each record to
rem a plain string first. Tee keeps the FULL log; the final Where-Object only
rem trims noisy cargo progress lines and blank lines from the *display*.
rem exit code is propagated from pnpm so failure detection still works.
powershell -NoProfile -ExecutionPolicy Bypass -Command "pnpm tauri dev 2>&1 | ForEach-Object { $_.ToString() } | Tee-Object -FilePath '%DEV_LOG%' | Where-Object { $_ -notmatch '^\s*$' -and $_ -notmatch '^\s*(Compiling|Downloading|Downloaded|Locking|Updating|Adding|Removing)\b' }; exit $LASTEXITCODE"
if errorlevel 1 (
  echo.
  echo [ERROR] SDCL failed to start. Full log saved to:
  echo        %DEV_LOG%
  echo Open sdcl-dev.log and send me its contents, or I will read it directly.
  pause
)

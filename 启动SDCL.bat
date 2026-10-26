@echo off
setlocal
rem SDCL launcher start script (dev mode)
rem NOTE: keep this file ASCII-only to avoid GBK encoding problems.

set "PATH=%USERPROFILE%\.cargo\bin;D:\downloads\node-global;D:\;%PATH%"
cd /d "%~dp0"

echo ============================================
echo   SDCL - starting in dev mode
echo   a window will open in a few seconds
echo ============================================
echo.

call pnpm tauri dev
if errorlevel 1 (
  echo.
  echo [ERROR] SDCL failed to start. See messages above.
  pause
)

@echo off
setlocal
cd /d "%~dp0"
call npm run traffic
if errorlevel 1 (
  pause
  exit /b 1
)
start "" "%~dp0dist\LibraLightLuda-stats.html"

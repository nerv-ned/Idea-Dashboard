@echo off
title Trading Notes (local test)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get the LTS version from https://nodejs.org and run this again.
  pause & exit /b 1
)
set PORT=3000
set DATA_DIR=%~dp0data
set NODE_NO_WARNINGS=1
rem Private settings (not published to GitHub). Create local-settings.bat with lines like:
rem   set INVITE_CODE=your-secret-code
rem   set COOKIE_SECURE=1
if exist "%~dp0local-settings.bat" call "%~dp0local-settings.bat"
if not defined INVITE_CODE (
  echo Set INVITE_CODE in local-settings.bat first.
  pause & exit /b 1
)
echo.
echo  Trading Notes starting on http://localhost:%PORT%
echo  Test data is stored in the "data" folder next to this file.
echo  Close this window to stop the server.
echo.
start "" "http://localhost:%PORT%"
node server.js
pause

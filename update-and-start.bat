@echo off
setlocal
title desk-pet
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 goto :no_node
node -e "const [a, b] = process.versions.node.split('.').map(Number); process.exit(a > 22 || (a === 22 && b >= 18) ? 0 : 1)"
if errorlevel 1 goto :no_node

rem The update can replace this file while it runs, and cmd reads a batch file
rem line by line. Everything after the update must stay on this one line.
node scripts\launch.ts && exit /b 0 || (pause & exit /b 1)

:no_node
echo desk-pet needs Node.js 22.18 or later: https://nodejs.org/
pause
exit /b 1

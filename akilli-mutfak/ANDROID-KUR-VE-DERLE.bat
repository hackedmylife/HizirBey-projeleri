@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0ANDROID-KUR-VE-DERLE.ps1"
if errorlevel 1 (echo Build failed. See the error above. & pause & exit /b 1)
pause

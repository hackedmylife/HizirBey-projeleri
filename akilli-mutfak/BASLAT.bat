@echo off
cd /d "%~dp0"
where node >nul 2>&1 || (echo Node.js 20+ gerekli. Tek HTML dosyasi cevrimdisi acilabilir. & pause & exit /b 1)
start "" http://localhost:8000/
node server\web.cjs
pause

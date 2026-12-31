@echo off
chcp 65001 >nul
title NOMOR-PARKIR Simulator Printer Thermal LAN (TCP 9100)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang atau tidak ada di PATH.
  echo Silakan pasang Node.js LTS dari https://nodejs.org lalu jalankan ulang file ini.
  echo.
  pause
  exit /b 1
)

echo [INFO] Menjalankan Simulator Printer Thermal LAN di TCP 127.0.0.1:9100 ...
call npm run simulator
echo.
echo [INFO] Simulator berhenti.
pause

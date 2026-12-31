@echo off
chcp 65001 >nul
title NOMOR-PARKIR Local Hardware Bridge (Port 3001)
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang atau tidak ada di PATH.
  echo Silakan pasang Node.js LTS dari https://nodejs.org lalu jalankan ulang file ini.
  echo.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo [INFO] Folder node_modules belum ditemukan. Menjalankan npm install...
  call npm install
  if errorlevel 1 (
    echo [ERROR] npm install gagal. Periksa koneksi internet lalu coba lagi.
    echo.
    pause
    exit /b 1
  )
)

echo [INFO] Menjalankan NOMOR-PARKIR Local Hardware Bridge di http://127.0.0.1:3001 ...
call npm run bridge
echo.
echo [INFO] Bridge berhenti.
pause

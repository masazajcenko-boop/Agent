@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Aurora Bridge
echo ========================================
echo          AURORA BRIDGE
echo ========================================
where py >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python launcher py.exe not found.
  echo Install Python 3.10+ or add it to PATH.
  pause
  exit /b 1
)
if not exist config.json (
  echo [SETUP] Copying config.example.json to config.json
  copy config.example.json config.json >nul
  echo.
  echo Open bridge\config.json and fill in:
  echo 1. GitHub fine-grained token with Issues: Read and write
  echo 2. A long random bridge_token for local access
  echo Then run START_BRIDGE.bat again.
  notepad config.json
  pause
  exit /b 0
)
py -3 server.py
if errorlevel 1 (
  echo.
  echo [ERROR] Bridge stopped. Check config and GitHub token permissions.
  pause
)

@echo off
setlocal
chcp 65001 >nul
title Aurora MCP - A-RAG connector
cd /d "%~dp0"

set "AURORA_RAG_URL=http://127.0.0.1:8765"
set "MCP_PORT=8787"

echo.
echo ==========================================
echo       AURORA MCP - LOCAL MEMORY
echo ==========================================
echo.

echo [CHECK] Checking A-RAG...
powershell -NoProfile -Command "try { $r=Invoke-RestMethod -Uri '%AURORA_RAG_URL%/health' -TimeoutSec 3; if ($r.status -ne 'ok') { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  echo [ERROR] A-RAG is not responding at %AURORA_RAG_URL%
  echo Start A-RAG first and run this file again.
  pause
  exit /b 1
)
echo [OK] A-RAG is online.

if not exist ".venv\Scripts\python.exe" (
  echo [SETUP] Creating MCP Python environment...
  py -3 -m venv .venv
  if errorlevel 1 goto no_python
)

echo [SETUP] Checking MCP dependencies...
".venv\Scripts\python.exe" -m pip install -r requirements.txt
if errorlevel 1 (
  echo [ERROR] Dependency installation failed.
  pause
  exit /b 1
)

echo.
echo [START] MCP endpoint: http://127.0.0.1:%MCP_PORT%/mcp
echo [INFO] Keep this window open while using Aurora MCP.
echo.
".venv\Scripts\python.exe" server.py
pause
exit /b 0

:no_python
echo [ERROR] Python 3 is not installed or the py launcher is unavailable.
pause
exit /b 1

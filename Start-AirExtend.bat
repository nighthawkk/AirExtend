@echo off
title AirExtend Host
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start-windows.ps1"
if errorlevel 1 (
  echo.
  echo AirExtend exited with an error. Press any key to close...
  pause >nul
)

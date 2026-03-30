@echo off
:: =====================================================================
:: RepoPilot OSS - Windows Launcher
:: =====================================================================
:: Thin entrypoint that launches the interactive PowerShell launcher.
:: Double-click this file or run it from any terminal.
:: =====================================================================

cd /d "%~dp0"
title RepoPilot OSS

:: Check for PowerShell
where powershell >nul 2>&1
if %errorlevel% neq 0 (
    echo.
    echo   RepoPilot OSS requires PowerShell to run.
    echo   PowerShell is included with Windows 7 SP1 and later.
    echo.
    echo   If you are on an older system, install PowerShell from:
    echo   https://github.com/PowerShell/PowerShell/releases
    echo.
    pause
    exit /b 1
)

:: Launch the interactive PowerShell launcher
:: -NoProfile          = skip user profile for clean environment
:: -ExecutionPolicy Bypass = allow running the launcher script
:: -File               = run the launcher script
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\launcher.ps1"

:: If PowerShell exits with an error, show it
if %errorlevel% neq 0 (
    echo.
    echo   The launcher exited with an error.
    echo   Try running diagnostics or check the output above.
    echo.
    pause
)

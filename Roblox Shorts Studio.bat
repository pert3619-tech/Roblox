@echo off
setlocal
title Roblox Shorts Studio
cd /d "%~dp0template"
node studio.mjs
if errorlevel 1 (
  echo.
  echo Studio baslatilamadi. Node.js kurulumunu kontrol edin.
  pause
)

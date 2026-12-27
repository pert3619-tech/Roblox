@echo off
setlocal
title Roblox Storytime - Video Oluştur
cd /d "%~dp0"
echo Roblox Storytime videosu hazırlanıyor. Bu işlem bilgisayarın hızına göre biraz sürebilir.
echo.
node "%~dp0template\run-video.mjs"
if errorlevel 1 (
  echo.
  echo Bir hata oluştu. Hata mesajını yukarıdan kontrol edin.
) else (
  echo.
  echo Video template\out klasörüne kaydedildi.
)
echo.
pause

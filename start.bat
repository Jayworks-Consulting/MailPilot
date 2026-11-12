@echo off
title MailPilot
cd /d "%~dp0"
netstat -aon | findstr ":3417 " | findstr LISTENING >nul && (
  echo MailPilot is already running - opening it in your browser.
  start "" http://localhost:3417
  timeout /t 2 >nul
  exit /b
)
start "" http://localhost:3417
node server.js
pause

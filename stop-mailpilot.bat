@echo off
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3417 " ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>&1
echo MailPilot stopped.
pause

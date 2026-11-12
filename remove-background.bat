@echo off
schtasks /delete /tn "MailPilot" /f
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3417 " ^| findstr LISTENING') do taskkill /PID %%a /F >nul 2>&1
echo MailPilot auto-start removed and the background process stopped.
pause

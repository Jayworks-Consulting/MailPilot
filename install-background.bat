@echo off
cd /d "%~dp0"
echo Setting MailPilot to start hidden whenever you sign in to Windows...
schtasks /create /tn "MailPilot" /tr "wscript.exe \"%~dp0run-hidden.vbs\"" /sc onlogon /f
if errorlevel 1 (echo Could not create the startup task. Try right-click ^> Run as administrator. & pause & exit /b 1)
echo Starting MailPilot now...
wscript.exe "%~dp0run-hidden.vbs"
timeout /t 3 >nul
start "" http://localhost:3417
echo.
echo Done. MailPilot now runs in the background. Open http://localhost:3417 any time.
echo To stop it, run stop-mailpilot.bat. To remove auto-start, run remove-background.bat.
pause

@echo off
rem Runs the Videohub bridge forever; restarts it 10 seconds after any exit.
cd /d "%~dp0.."
if not exist "%~dp0config.bat" (
  echo Missing windows\config.bat - copy config.example.bat to config.bat and edit it.
  pause
  exit /b 1
)
call "%~dp0config.bat"
:loop
python videohub_bridge.py >> "%~dp0videohub-bridge.log" 2>&1
timeout /t 10 /nobreak >nul
goto loop

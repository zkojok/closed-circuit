@echo off
rem Runs the stream monitor forever; restarts it 10 seconds after any exit.
cd /d "%~dp0.."
if not exist "%~dp0config.bat" (
  echo Missing windows\config.bat
  pause
  exit /b 1
)
if not exist "monitor\streams.json" (
  echo Missing monitor\streams.json - copy streams.example.json to streams.json and edit it.
  pause
  exit /b 1
)
call "%~dp0config.bat"
:loop
python monitor\stream_monitor.py >> "%~dp0stream-monitor.log" 2>&1
timeout /t 10 /nobreak >nul
goto loop

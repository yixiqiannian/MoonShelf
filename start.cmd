@echo off
setlocal
cd /d "%~dp0"
if not exist ".venv\Scripts\python.exe" (
  where py >nul 2>&1
  if errorlevel 1 (python -m venv .venv) else (py -3 -m venv .venv)
  if errorlevel 1 goto fail
)
if not exist ".venv\installed-0.1.0" (
  ".venv\Scripts\python.exe" -m pip install -r backend\requirements.txt
  if errorlevel 1 goto fail
  type nul > ".venv\installed-0.1.0"
)
".venv\Scripts\python.exe" start.py
if errorlevel 1 goto fail
exit /b 0
:fail
echo Please check your Python version, pip, and the error above.
pause
exit /b 1

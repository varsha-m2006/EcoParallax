@echo off
REM EcoParallax: start the app on Windows. Opens http://localhost:8000
cd /d "%~dp0backend"
if not exist .env (
  copy .env.example .env >nul
  echo Created backend\.env - add your free Gemini key there to switch on real AI identification.
)
python -m pip install -q -r requirements.txt
start "" http://localhost:8000
python -m ecoparallax serve --port 8000

#!/usr/bin/env sh
# EcoParallax: start the app on macOS / Linux. Then open http://localhost:8000
cd "$(dirname "$0")/backend" || exit 1
[ -f .env ] || { cp .env.example .env; echo "Created backend/.env - add your free Gemini key there to switch on real AI identification."; }
python3 -m pip install -q -r requirements.txt && python3 -m ecoparallax serve --port 8000

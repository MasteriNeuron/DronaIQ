@echo off
REM Start the DronaIQ Tally connector. Set the token once with:  setx DRONAIQ_CONNECTOR_TOKEN "dq1...."
cd /d "%~dp0"
node agent.mjs
pause

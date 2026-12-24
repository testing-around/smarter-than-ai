@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Installing Smarter Then AI room server packages...
  call npm install
)
echo Starting Smarter Then AI room server on port 8787...
echo If Windows Firewall asks, allow Node.js on private networks.
node index.js
pause

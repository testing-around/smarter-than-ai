# Multi-Device (QR) play

Use one computer as the room server while you test Smarter Then AI at home. Later you can put the same `server/` folder on Render. The app does not need a code change for that move.

## 3 steps on Daniel's Windows PC

1. Start the room server.
   - Double-click `server/start-server.bat`, **or**
   - Open a terminal and run:
     ```bat
     cd server
     npm install
     npm start
     ```
   - From the repo root you can also run `npm run server` after `server/npm install`.
2. Allow port **8787** through Windows Firewall if Windows asks. Choose **Private networks**.
3. Copy the URL the server prints, for example `http://192.168.x.x:8787` or a Tailscale `http://100.x.y.z:8787`. In the app: **Host QR Game** (or **New game**, then **MULTI-DEVICE (QR)** at the top of Setup), paste the URL, tap **Test**, then **Create Room**. Players scan the QR code. No app install is required on their phones.

The host phone or tablet and every player device must be able to reach that URL (same Wi-Fi, or Tailscale).

## What players see

Scanning the QR opens `http://<server>/join/ABCD`. They type a name, pick an emoji, and tap **Join Game**. Each question shows four big answer buttons. A tap locks in. Right answers are **+1**. Wrong or blank answers are **0**.

## Deploy the same server to Render later

1. Create a Render **Web Service**.
2. Root directory: `server`
3. Build command: `npm install`
4. Start command: `npm start`
5. Render sets `PORT` automatically. The server already binds to `0.0.0.0`.
6. Optional: set `PUBLIC_URL` to the Render URL, for example `https://your-service.onrender.com`.

Then paste that `https://...` URL into the app's Room Server URL field. Use `https` / `wss` on Render. Local testing can keep using `http` / `ws`.

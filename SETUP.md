# Timothy's Browser — Setup & Deployment Guide

## Project Structure

```
timothys-browser/
├── server.js          ← Node.js proxy backend
├── package.json       ← Dependencies
├── public/
│   └── index.html     ← The browser UI (copy index.html here)
└── SETUP.md           ← This file
```

---

## Step 1 — Local Setup (Test on your computer)

### Requirements
- Node.js v16 or newer → https://nodejs.org

### Instructions

```bash
# 1. Create the project folder
mkdir timothys-browser
cd timothys-browser

# 2. Copy your files:
#    - server.js      → timothys-browser/server.js
#    - package.json   → timothys-browser/package.json
#    - index.html     → timothys-browser/public/index.html

mkdir public
# (move index.html into public/)

# 3. Install dependencies
npm install

# 4. Start the server
npm start

# 5. Open your browser and go to:
#    http://localhost:8080
```

That's it! Timothy's Browser runs locally. Pages will now actually load through the proxy.

---

## Step 2 — Deploy Online (So you can use it anywhere)

Pick one of these free hosting options:

---

### Option A — Railway (Recommended, easiest)

1. Go to https://railway.app and sign up (free)
2. Click **New Project → Deploy from GitHub Repo** (or use their CLI)
3. Upload/push your `timothys-browser` folder
4. Railway auto-detects Node.js and runs `npm start`
5. Click your deployed URL — it looks like:
   `https://timothys-browser-production.up.railway.app`
6. **Copy that URL** and paste it into `index.html` on this line:
   ```js
   const PROXY_BACKEND = 'https://your-railway-url.up.railway.app';
   ```

**Free tier:** 500 hours/month — enough for personal use.

---

### Option B — Render

1. Go to https://render.com, sign up (free)
2. New → Web Service → connect your GitHub repo (or upload manually)
3. Build command: `npm install`
4. Start command: `node server.js`
5. Your URL: `https://timothys-browser.onrender.com`
6. Update `PROXY_BACKEND` in index.html with that URL

**Note:** Free tier spins down after 15 min of inactivity (first load is slow).

---

### Option C — Replit (Easiest, no account needed for basics)

1. Go to https://replit.com
2. Create a new Repl → choose **Node.js**
3. Upload `server.js`, `package.json`, and put `index.html` in a `public/` folder
4. Click Run
5. Replit gives you a URL like `https://timothys-browser.yourusername.repl.co`
6. Update `PROXY_BACKEND` in index.html with that URL

---

### Option D — Your own VPS (Advanced)

```bash
# On your server (Ubuntu/Debian):
git clone <your-repo> timothys-browser
cd timothys-browser
npm install

# Run with PM2 (keeps it alive)
npm install -g pm2
pm2 start server.js --name timothys-browser
pm2 save
pm2 startup
```

Set up Nginx as a reverse proxy:
```nginx
server {
    listen 80;
    server_name yourdomain.com;
    location / {
        proxy_pass http://localhost:8080;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```

---

## Step 3 — Connect the UI to your backend

After deploying, open `public/index.html` and find this line near the top of the `<script>` section:

```js
const PROXY_BACKEND = window.PROXY_BACKEND || (window.location.hostname === 'localhost' ? 'http://localhost:8080' : window.location.origin);
```

If your frontend and backend are on the **same server** (recommended), you don't need to change anything.

If they're on different servers, hardcode your backend URL:
```js
const PROXY_BACKEND = 'https://your-backend-url.com';
```

---

## Keyboard Shortcuts

| Shortcut | Action |
|----------|--------|
| Ctrl+T | New tab |
| Ctrl+W | Close tab |
| Ctrl+R | Reload |
| Ctrl+L | Focus address bar |
| Alt+← | Back |
| Alt+→ | Forward |

---

## Troubleshooting

**Pages don't load / "proxy connection failed" error:**
- Make sure your server is running (`npm start`)
- Check the URL in `PROXY_BACKEND` is correct
- Some sites (Cloudflare-protected) may block proxy access — this is normal

**Google Autocomplete doesn't work:**
- This uses Google's public suggest API — it works automatically with no key needed
- If blocked on your network, suggestions will gracefully fall back to history-only

**"Cannot find module" error:**
- Run `npm install` in your project folder

**Port already in use:**
- Change the port: `PORT=3000 npm start`
- Or edit `server.js`: change `const PORT = 8080` to any free port

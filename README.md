# Ransom Note Pitch

A multiplayer party game: every room gets one random pool of 15 words, and every player gets 45 seconds to assemble an excuse, apology, or movie pitch. Drag and drop on desktop; tap words on mobile.

## Deploy on Render

1. Push this project folder to a GitHub repository.
2. In Render, choose **New → Blueprint** and connect that repository. Render reads `render.yaml` and creates the web service.
3. Wait for the service to finish deploying, then open its `onrender.com` URL and create a room.
4. Share the room code or invite link with friends. Everyone should open the same Render URL.

You can also create a Render **Web Service** manually with:

- **Runtime:** Node
- **Build command:** `npm install`
- **Start command:** `npm start`
- **Health check path:** `/healthz`

No database or environment variables are needed. Room state is held by the running Node service and expires after 24 hours of inactivity. On Render's free plan, the service can spin down while idle; active rooms are not durable across a service restart or redeploy. For persistent rooms across restarts or multiple server instances, a database would be needed.

## Run locally

```sh
npm start
```

Open `http://localhost:3000`.

## Game flow

- The host creates a room and shares its invite link or code.
- Friends join before the host starts the 45-second timer.
- Everyone gets the same 15 words and builds a pitch by dragging or tapping words.
- The round reveals after everyone submits or the shared timer expires.
- Players vote, see the winner, and the host can start another round.

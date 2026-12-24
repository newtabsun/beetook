# Broadcast server for "Upload & Schedule Live"

Needed only when the feature is opened. Until then nothing runs and nothing costs money; the app hides the feature.

Machine: any Linux VPS with Docker, 2 CPU cores, 4 GB memory, 80 GB disk or more. Preparing a video uses the CPU once; a running
live only copies ready frames (about 2 Mbit/s upload per live, however many people watch: LiveKit serves the viewers).

1. Point a DNS name (for example `media.beetook.com`) at the server.
2. `git clone https://github.com/newtabsun/beetook && cd beetook/server/broadcaster`
3. `cp .env.example .env` and fill in the keys on the server itself.
4. `docker compose up -d --build`
5. `https://media.beetook.com/health` answers `{"ok":true}`. Admin panel -> Scheduled live shows "Server online".
6. Admin panel -> Scheduled live: switch the service on and give access to one user.

Run ONE copy only. After a restart running lives continue at the right moment. Update: `git pull && docker compose up -d --build`.

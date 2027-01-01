# ARDI POKER

Private Texas Hold'em for 2–9 players, virtual chips only.

## Cloudflare deployment
The project includes a Cloudflare Worker backend, Durable Objects for shared room state, and Workers Static Assets for the web client.

1. In Cloudflare Dashboard, open **Workers & Pages** → **Create** → **Import a repository**.
2. Connect GitHub and select `ardalanalz-rgb/Ardi-poker`.
3. Keep the detected `wrangler.toml` configuration and deploy.
4. The resulting `*.workers.dev` address is the game URL. Share the same room code with friends.

The account owner must authorize the GitHub connection and initial deployment. The game uses virtual chips only; no real-money features are included.

## Local development
```bash
npm install --save-dev wrangler
npx wrangler dev
```

import { spawn } from 'node:child_process';

import { loadConfig } from '../src/config.ts';

/**
 * Opens the HTTPS tunnel (ngrok) to this server, so phones reach the laptop from anywhere, also
 * on mobile data. Keep it running next to the server.
 *
 *   npm run tunnel -w @shoot/server
 *
 * The address comes from TUNNEL_URL in server/.env.local. A fixed ngrok address (one is free:
 * dashboard.ngrok.com → Domains) stays the same every day, so the demo builds can have it inside.
 * Without TUNNEL_URL, ngrok picks a new random address each time.
 */
const { port, tunnelUrl } = loadConfig(process.env);
if (!tunnelUrl) {
  console.log('No TUNNEL_URL in server/.env.local, so ngrok picks a random address.');
}

const ngrok = spawn('ngrok', ['http', String(port), ...(tunnelUrl ? ['--url', tunnelUrl] : [])], {
  stdio: 'inherit',
});
ngrok.on('error', () => {
  console.error(
    'Couldn’t start ngrok. Install it (https://ngrok.com/download), then once: ngrok config add-authtoken <token>',
  );
  process.exit(1);
});
ngrok.on('exit', (code) => process.exit(code ?? 0));

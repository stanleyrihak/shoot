import { spawn } from 'node:child_process';

import { internetProblems, loadConfig } from '../src/config.ts';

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
const config = loadConfig(process.env);
const { port, tunnelUrl } = config;

// The tunnel puts the server on the internet. Refuse while its settings are only fit for
// the Wi-Fi at home: anyone with the address could then sign in as a café.
const problems = internetProblems(config);
if (problems.length > 0) {
  console.error('Not opening the tunnel. Anyone with the address could reach this server, and:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}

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

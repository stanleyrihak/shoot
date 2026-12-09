# Running the apps

Run every command from the repository root (`shoot/`).

## Every day

```bash
npm run dev
```

This starts the server and Metro for both apps, in one terminal. Leave it open. Press Ctrl+C to stop everything.

On the phone, open the app and tap the server it lists: port 8081 is the customer app, 8082 the seller app. Then edit the code: the phone shows each change a second after you save.

- The iPhone has the customer app, the Android phone the seller app.
- The phones and the MacBook must be on the same Wi-Fi.
- `console.log` prints in the terminal, next to the app's name.
- Sign in with SMS code `123456`. The seller is `seller@shoot.com` / `1234`.

## When you need a new build

| Command | Builds | How it gets to the phone |
|---|---|---|
| `npm run iphone:customer` | customer, development | By cable, takes a few minutes |
| `npm run iphone:seller` | seller, development | By cable |
| `npm run android:customer` | customer, development | EAS, then scan the QR code it shows |
| `npm run android:seller` | seller, development | EAS, then scan the QR code it shows |
| `npm run iphone:customer:demo` | customer, demo | By cable |
| `npm run iphone:seller:demo` | seller, demo | By cable |
| `npm run android:customer:demo` | customer, demo | EAS, then scan the QR code it shows |
| `npm run android:seller:demo` | seller, demo | EAS, then scan the QR code it shows |

Build again only:

- every 7 days on the iPhone (`npm run dev` warns you the day before)
- after adding a package with native code, or changing `app.json` or `app.config.ts`

A change in `src/` or `packages/` never needs a build.

An EAS build takes 10 to 20 minutes. You can press Ctrl+C while it waits: the build goes on, and the QR code is also on expo.dev → Builds.

## Demo

A week before at most, build the demo apps. Every app goes on both phones, so the phones can swap roles:

```bash
npm run iphone:customer:demo
npm run iphone:seller:demo
npm run android:customer:demo
npm run android:seller:demo
```

On the day:

```bash
npm run demo
```

This starts the server and the ngrok tunnel. The apps then work on any Wi-Fi or on mobile data. Check: `https://chance-clean-petted.ngrok-free.dev/config` shows `{"payments":...}` (ngrok shows a warning page first).

A development build and a demo build of one app replace each other on the phone. After the demo, run the development builds again.

## When something doesn't work

| Problem | Fix |
|---|---|
| The app lists no server | Is `npm run dev` running? Same Wi-Fi? Otherwise tap "Enter URL manually": `http://<Mac IP>:8081` (or `:8082`). `ipconfig getifaddr en0` prints the Mac IP. |
| It works at home but not at school | School Wi-Fi blocks phones from reaching the Mac. Turn on the iPhone's hotspot, connect the Mac and the Android phone to it, restart `npm run dev`. |
| "Untrusted Developer" on the iPhone | Settings → General → VPN & Device Management → your Apple ID → Trust. |
| The iPhone app doesn't open any more | 7 days are over. Run its `npm run iphone:...` again. |
| "No iPhone found" | Plug in the cable, unlock the iPhone. The first time, turn on Settings → Privacy & Security → Developer Mode. |
| "Port 4000/8081 already in use" | Something still runs. `lsof -i :4000` shows what; stop it. |
| `npm run demo` says the tunnel needs a token | Once: `ngrok config add-authtoken <token>` (from dashboard.ngrok.com). |

Facts behind the scripts: a free Apple account allows 3 own apps on an iPhone, for 7 days each. `npx expo run:ios` fails with it, so `scripts/iphone.sh` builds with `xcodebuild -allowProvisioningUpdates` and team `TPWSA58WXB`. `GOOGLE_MAPS_API_KEY` for Android is stored on EAS for both apps.

## For Claude

"Start development" (spusti development): run `npm run dev` with `run_in_background`, output to a log file. When the log shows `Shoot server on http://localhost:4000` and both Metro servers waiting, tell the user the Mac IP and the ports. Read the log for `console.log` output and errors. If the iPhone app is missing or older than 7 days, run `npm run iphone:customer` first (the iPhone must be on the cable). Don't start EAS builds without asking: the free plan has a monthly limit.

"Start the demo" (spusti ukážkový build): check that the demo builds are installed and less than 7 days old, building the iPhone ones if needed. Run `npm run demo` in the background, then check `curl https://chance-clean-petted.ngrok-free.dev/config`.

Stop the background processes when the user is done.

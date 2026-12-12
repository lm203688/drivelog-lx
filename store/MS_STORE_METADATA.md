# DriveLog — Microsoft Store Metadata (EN)

> All user-visible store copy is English. Product name: **DriveLog**. Publisher: **LxStudio**.

## Identity

| Field | Value |
|---|---|
| Product name | DriveLog — Local-first vehicle maintenance & charging log with AI service prediction |
| Publisher | LxStudio |
| Category | Automotive |
| Age rating | Everyone (E) — no adult content, no data collection beyond local processing |
| Primary language | English (United States) |
| Price tier | Free with optional one-time Pro upgrade ($19.99 one-time) via Paddle (out-of-band) |

## PWABuilder inputs

| Field | Value |
|---|---|
| App URL | https://lm203688.github.io/drivelog-lx/ |
| Web manifest URL | https://lm203688.github.io/drivelog-lx/manifest.webmanifest |
| Package name | com.lxstudio.drivelog |
| Publisher display name | LxStudio |
| Support URL | https://lm203688.github.io/drivelog-lx/ |

## Short description (73 chars, limit 100)

> Local-first vehicle maintenance & charging log with AI service prediction

## Long description

Log a service, a charge or an expense in seconds, track cost per 100 km (or per kWh), and get an AI prediction of your next service cost from your own history. Bring your own Gemini key: requests go directly from your browser to the provider. All data stays on your device. No servers, no accounts, no telemetry.

**Everything is stored on your device.** No servers, no accounts, no telemetry. AI features use your own key (Google Gemini); requests go directly from your app to that provider — we are not in the middle.

**Free** — no account, no sign-up:
- Log up to 15 entries per week, plus 3 AI service predictions per month
- up to 3 AI service predictions per month

**Pro (one-time, via Paddle)**: Everything in Free, no weekly or monthly limits, plus CSV import/export, up to 3 vehicles and a custom service items library ($19.99 once).

**FAQ**

- **Where is my vehicle data stored?** On your device in IndexedDB. Nothing is uploaded, and the app works offline.
- **How does the AI service prediction work?** It uses a bring-your-own-key model. Your recent maintenance history is sent straight from your browser to the provider you configure (Gemini); we are not in the middle and we do not store the request.
- **Is this manufacturer or legal advice?** No. DriveLog is a log and a planning aid. The service reminder and the AI prediction are estimates from your own data, not manufacturer specifications or legal advice.
- **Is there a free version?** Yes - up to 15 entries per week, 1 vehicle and 3 AI service predictions per month are free. Pro removes the limits and adds CSV import/export, up to 3 vehicles and a custom service items library.
- **How much is Pro?** $19.99 one-time, no subscription.

## Keywords (8)

vehicle log, car maintenance, car log, odometer, service reminder, EV charging, cost per 100km, cost per kWh

## Screenshots (1920×1080, English captions — CAPTURE ON A REAL DEVICE BEFORE SUBMITTING)

| File | Caption |
|---|---|
| `screenshots/01-shot1.png` | Log a service, a charge or an expense in seconds (date, odometer, cost) |
| `screenshots/02-shot2.png` | Vehicle profile: plate, model, year and fuel type, with per-vehicle records |
| `screenshots/03-shot3.png` | Cost statistics by vehicle, year and type, plus cost per 100 km or per kWh |
| `screenshots/04-shot4.png` | AI service prediction from your own history (bring your own Gemini key) |
| `screenshots/05-shot5.png` | Service reminder from your odometer and your next-service threshold |

## Icons

- 44×44 (store), 50×50, 120×120, 192×192, 512×512 (repo `icons/`, all generated at assembly).
- Design: product icon glyph, no text.

## Legal / privacy URLs (live)

- Privacy policy: https://lm203688.github.io/drivelog-lx/pages/privacy.html
- Terms of service: https://lm203688.github.io/drivelog-lx/pages/terms.html
- Refund policy: https://lm203688.github.io/drivelog-lx/pages/refund.html

## Release notes

v1.0.0 initial release.

## Open item — out-of-band Paddle (O3)

The Pro upgrade is purchased through **Paddle** (out-of-band checkout), not Microsoft IAP. This path is validated live on PicPress Pro and TextLoom (both MSIX + out-of-band Paddle). If certification flags in-app payments, submit the free-tier store build and keep the PWA (with Paddle Pro) as the full version.

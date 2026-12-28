# ParkFee

**Snap the parking rate sign. Know what you owe. Auto-stop when you drive away.**

ParkFee is an iOS parking fee tracker built for complex U.S. rate signs. It starts the timer on shutter press, reads the sign entirely on-device, shows your live fee and next rate jump, and stops automatically when you drive off.

[中文说明](README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [CI](https://github.com/RRRFFF360/parkfee/actions) · [MIT License](LICENSE)

Part of **Richard's Handy Tools** (`RRRFFF360`).

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/home.png" width="240" alt="ParkFee home screen" />
  <img src="docs/screenshots/active.png" width="240" alt="ParkFee active parking timer and fee chart" />
  <img src="docs/screenshots/check.png" width="240" alt="ParkFee sign check prompt" />
</p>

<p align="center"><em>Rendered from the built-in web preview using sample demo data.</em></p>

---

## Why ParkFee?

- **Instant timer:** The clock starts the moment you take the photo. Sign reading and garage lookup run afterward.
- **Never guesses a wrong price:** Unknown terms stay `null`. When something is ambiguous (like calendar-day vs. 24-hour cap reset), ParkFee shows a range or `—` and asks you to verify.
- **Privacy-first & free:** Uses Apple Vision OCR and Apple's on-device model. No backend, no API keys—photos and location traces stay on your phone by default.
- **Safe auto-stop:** Combines location and motion activity so walking away, taking a rideshare/bus, or moving inside a garage does not stop the timer. Auto-stops can always be undone.
- **Bilingual UI:** Automatically follows your iPhone language (English or Simplified Chinese).

---

## Honest Current Status (`v0.1.0` / `Dec 27 A`)

We report real, unvarnished numbers:

| Area | Status |
|---|---|
| Billing engine (steps, caps, holidays, DST, early-bird) | Complete, covered by automated tests |
| Sign reading on **unseen** real signs (first try) | **7 / 26** (Set 1: 4/16, Set 2: 3/10), **0 confident-but-wrong** |
| Sign reading after tuning on those 26 transcripts | 24 / 26 (22 ask to check, 2 sure, 2 wrong-but-ask) |
| Synthetic benchmark (66 hand-written signs) | 65 / 66 (0 wrong without warning) |
| On-device speed (iPhone 17 Pro Max, iOS 27.3.1) | OCR ~0.4–0.5 s · on-device model ~2.3–2.9 s |
| Auto-stop on drive-off | Passed **1 / 1** real road test so far (more testing needed) |
| Lock screen / Live Activity & notifications | Implemented, still verifying on device |
| Crowdsourced garage rates | Not yet in iOS |

See [docs/HANDOFF.md](docs/HANDOFF.md) for full details and open questions.

---

## How Sign Reading Works (`core/understand.js`)

1. **Apple Vision OCR** extracts text and bounding boxes in two passes.
2. **`layoutSign`** corrects tilt, separates side-by-side signs, and pairs each price with nearby text (trying left / below / right layouts).
3. **`labelSign`** classifies each price (`UPTO`, `EACH`, `MAX`, `DAY`/`VISIT`, `SPECIAL`, `SKIP`).
4. For unknown prices only, Apple's on-device model picks from a fixed multiple-choice prompt.
5. **`compile`** converts labels into billing rules and cross-checks against the older whole-sign parser (`parseBest`).
6. If still uncertain on supported devices (iPhone 17 Pro class, iOS 27+), the model inspects the photo using **constrained dynamic choices** built strictly from durations and days actually found on the sign—so it cannot hallucinate numbers.

---

## Help Without Writing Code

You don't need to be a developer to improve ParkFee. The single most useful contribution right now is **unseen real parking rate signs**:

- Transcribe a sign (or paste sanitized output from **Text on the sign + → Send reading details**), add expected fees for 2–3 example stays, and open an Issue.
- Or report real-world auto-stop results (drives and walk-away tests).

See [CONTRIBUTING.md](CONTRIBUTING.md) for guidelines and test scoring rules.

---

## Install on iPhone (Mac + Free Apple Account)

Requirements: macOS Tahoe 26.2+, Xcode 26.4+, Node.js LTS (22.13+ / 24.3+ / 26+).  
Apps signed with a free Apple account expire after **7 days**—reinstall without deleting the app to keep your parking history.

```bash
git clone https://github.com/RRRFFF360/parkfee.git
cd parkfee
```

1. Open `app.json` and change `bundleIdentifier` (`com.richard2026.parkfee`) to your own unique reverse-DNS ID.
2. Run `bash setup-mac.sh`. It installs dependencies, runs `npx expo prebuild -p ios`, and opens Xcode.
3. In Xcode:
   - **Xcode → Settings → Accounts**: sign in with your Apple ID.
   - Select both **ParkFee** and **ExpoWidgetsTarget** under **TARGETS → Signing & Capabilities**, enable **Automatically manage signing**, and choose your **Personal Team**.
   - **Product → Scheme → Edit Scheme → Run**: set **Build Configuration** to **Release** (required to run untethered).
   - Select your iPhone and click ▶.
4. On iPhone: enable **Developer Mode** if prompted, and trust your developer profile under **Settings → General → VPN & Device Management**.

---

## Development & Tests

```bash
npm install
npm run typecheck   # TypeScript check
npm test            # Billing, departure detection, sign parsing, and simulated iOS flows
npm run score       # Score the 26 real web-sign OCR transcripts
npm run build:check # Unsigned Xcode build check (macOS only)
```

### Project Layout

- `core/` — Pure JS billing engine (`engine.js`), departure detector (`sense.js`, `detector.js`), sign readers (`understand.js`, `label.js`, `parse.js`), and benchmarks.
- `src/` — React Native UI (`App.tsx`), background tracking/notifications (`background.ts`), scan bridge (`scan.ts`), localization (`i18n.ts`), local storage (`store.ts`).
- `modules/parking-sense/ios/ParkingSenseModule.swift` — Native Swift module (Vision OCR, on-device Foundation Models, motion activity, nearby garages).
- `sim/` — Headless simulator harness testing `background.ts` and `scan.ts` against mock iOS APIs.

---

## License

MIT © 2026 [Richard's Handy Tools (RRRFFF360)](LICENSE)

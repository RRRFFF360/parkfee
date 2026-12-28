# Contributing to ParkFee

Thank you for checking out ParkFee! Every contribution helps—whether or not you write code.

## Help without writing code (most valuable right now!)

ParkFee's biggest challenge is **first-try accuracy on real, unseen parking rate signs**. Synthetic tests can only go so far.

1. **Submit a real parking sign (text only, no private photos needed)**
   - Open an issue with the **transcribed text** of the sign (or the sanitized output from **Text on the sign + → Send reading details** in the app).
   - Remove any personal location, license plate, or GPS details before posting.
   - Include the **expected total fee** for a few example stays (e.g., "Wed 10:00 AM entry, 4 hours = $9; Sat 6:00 PM entry, 3 hours = $12").
   - Note which city or operator it is from (optional).

2. **Test auto-stop on real drives**
   - Record the scenario (surface lot, multi-level garage, underground), when you actually drove away, and when ParkFee stopped the timer.
   - Also report any **false stops** (walking away, taking a taxi/transit, moving spaces inside the same lot).

3. **Test on older iPhone models**
   - Let us know whether Apple's on-device model is available on your iPhone / iOS version, how fast text recognition runs, and whether the check cards make sense.

## Rules you should not break

When submitting code changes, please keep these core principles intact:

1. **When unsure, ask—never show a wrong price.** Unknown terms stay `null`; fees show a range or `—`.
2. **Never falsely stop a timer.** Walking away, taking a rideshare/bus, or moving inside a garage must not stop the session. Auto-stop must always be undoable.
3. **All fee math lives in `core/engine.js`.** Models never calculate money or invent durations/prices that are not on the sign.
4. **Start the timer on shutter press.** Reading the sign and finding the garage happen afterward.
5. **On-device first.** Do not add paid cloud AI or upload photos/location traces without explicit user opt-in.

## Sign-reading scoring rule

If you add a new real sign to the test set:
1. Write down the expected answers **before** editing any parsing code.
2. Freeze the code, run the benchmark once, and record the **first-try score**.
3. Only after recording it, make improvements. Once tuned on a sign, never count that sign as a blind test score again.

## Running checks locally

```bash
npm install
npm run typecheck
npm test
npm run score      # Scores the 26 real web-sign OCR transcripts
```

GitHub Actions automatically runs `npm run typecheck` and `npm test` on every pull request.

## Pull requests

- Keep changes focused and small.
- Update or add tests in `core/` or `sim/` for behavior changes.
- Every UI string in `src/i18n.ts` must include both English and Chinese (`['English', '中文']`).
- If you change app behavior that runs on iPhone, bump `VERSION` in `src/scan.ts`.

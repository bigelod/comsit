# DETECT_STANDALONE.md

## Purpose

Define how a web app running in a browser detects whether it is on:

- an Android phone,
- a Meta Quest headset,
- a Pico 4 Ultra headset,
- a future standalone VR headset (including Steam Frame),
- a desktop browser (with or without PC VR),
- an unknown headset that has not been seen yet.

The result is used to choose UI defaults (flat vs. headset layout, whether to show an Enter VR button), not to block access. The flat 2D UI must always work, even if detection fails.

This document is written for a sub-agent to implement from scratch. No native code, no app-store SDK, no server-side UA parsing required.

## Context / Constraints

- Browser only. JavaScript in a web page.
- Must work over HTTPS or localhost. WebXR requires a secure context. On HTTP, `navigator.xr` will be missing. Treat that as no XR, not as an error.
- Must not assume the user wants VR. Detection chooses defaults and button visibility. Entering VR always requires a user gesture.
- Must not break if the browser reduces / freezes the User-Agent, or if a new headset ships with an unknown UA.
- Keep all detection in one module / one function. Do not scatter `if (isQuest)` checks through UI code.

## Core Principle

Capability first, UA second, generic fallback last.

1. Ask the browser what it can do via WebXR: `navigator.xr.isSessionSupported('immersive-vr')` and `immersive-ar`.
2. Use the User-Agent (UA) plus Client Hints only to label a known brand / model for UI tweaks and logging.
3. If the device is unknown but it can do immersive VR and it is not a phone, treat it as a generic headset.
4. If everything fails, fall back to flat desktop / phone UI. Never fall back to assuming VR.

Meta's own guidance is the same: do not guess features from the UA, ask the browser.

## Return Contract

Implement one async function:

```js
async function detectDevice()
```

It must return an object with this shape:

```js
{
  form: 'standalone-vr' | 'headset' | 'phone' | 'desktop',
  // standalone-vr = known standalone headset (Quest, Pico, etc.)
  // headset = generic headset / PC VR (can do immersive-vr, not a phone, brand unknown)
  // phone = Android / iOS phone
  // desktop = desktop browser, no immersive VR
  brand: 'quest' | 'pico' | 'steam-frame' | 'vision-pro' | null,
  model: string, // best-effort, may be empty. e.g. "Quest 3", "PICO 4 Ultra", ""
  canVR: boolean, // navigator.xr.isSessionSupported('immersive-vr')
  canAR: boolean, // navigator.xr.isSessionSupported('immersive-ar')
  hasVRToken: boolean, // UA contains a standalone "VR" token
  ua: string // raw navigator.userAgent, for logging / debugging
}
```

Rules for `form`:

- If `brand` is `quest` or `pico`, `form` is `standalone-vr`, regardless of `canVR`. A Quest in flat browser mode is still a Quest.
- Else if `canVR` is true and the UA is not a phone UA, `form` is `headset`. This is the future-proof bucket.
- Else if UA is a phone UA, `form` is `phone`.
- Else `form` is `desktop`.

Do not add more form values without updating all UI branching. Do not return `unknown` as a form. Map unknown to `headset`, `phone`, or `desktop` using the rules above.

## UA Reference

All three main targets run Android underneath in some form, so `Android` alone means nothing.

### Meta Quest

Example (Quest 2, older browser):

```
Mozilla/5.0 (X11; Linux x86_64; Quest 2) AppleWebKit/537.36 (KHTML, like Gecko) OculusBrowser/18.1.0.2.46.337441587 SamsungBrowser/4.0 Chrome/95.0.4638.74 VR Safari/537.36
```

Pattern:

- Contains `Quest 2`, `Quest 3`, `Quest 3S`, or `Quest Pro` in parentheses.
- Contains `OculusBrowser/` (browser is now called Meta Quest Browser, but the UA token has historically kept `OculusBrowser`).
- Contains a standalone `VR` token.
- Reports `X11; Linux x86_64` even though the hardware is ARM. Do not rely on architecture from the UA.

Future Quest models will likely follow the same shape with a new model name. Match `quest` generically, do not hardcode only `Quest 2` / `Quest 3`.

### Pico 4 Ultra

Example:

```
Mozilla/5.0 (X11; Linux x86_64; PICO 4 Ultra OS5.20.0 like Quest) AppleWebKit/537.36 (KHTML, like Gecko) PicoBrowser/5.0.0 Chrome/125.0.6422.53 VR Safari/537.36 OculusBrowser/7.0
```

Older examples follow the same shape:

```
Mozilla/5.0 (X11; Linux x86_64; Pico Neo3 Link OS5.8.4.0 like Quest) AppleWebKit/537.36 (KHTML, like Gecko) PicoBrowser/3.3.22 Chrome/105.0.5195.68 VR Safari/537.36
Mozilla/5.0 (X11; Linux x86_64; PICO 4 OS5.8.2 like Quest) AppleWebKit/537.36 (KHTML, like Gecko) PicoBrowser/3.3.38 Chrome/105.0.5195.68 VR Safari/537.36
```

Pattern:

- Contains `PICO` / `Pico` plus a model, e.g. `PICO 4 Ultra`, `PICO 4`, `Pico Neo3`.
- Contains `PicoBrowser/`.
- Contains a standalone `VR` token.
- Contains `like Quest` and `OculusBrowser/7.0` for compatibility.

This is the critical ordering trap. If you check for Quest / Oculus first, every Pico will be misclassified as a Quest. Check Pico first, always.

### Android Phone

Example:

```
Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/12x Mobile Safari/537.36
```

Pattern:

- Contains `Android` and `Mobile`.
- Does NOT contain `VR` token, `Quest`, `Pico`, `OculusBrowser`, `PicoBrowser`.
- Does NOT contain `X11; Linux x86_64; Quest` or `X11; Linux x86_64; PICO`.

### Desktop

Typical desktop Chrome / Edge / Firefox UA. No `Mobile`, no `Quest` / `Pico`, no `VR` token, `canVR` is false unless a PC VR headset is connected and WebXR is available. If a PC VR headset is connected, `canVR` may be true. That should map to `headset`, not `standalone-vr`. Do not assume standalone controls, roomscale, or passthrough in that case.

### Steam Frame

Do not expect a stable, published Quest / Pico-style UA to match.

Known facts to design around:

- Standalone headset, runs SteamOS 3 (Arch Linux base, ARM64), not Android.
- Ships with a full Linux desktop and a Chromium browser.
- At launch, the browser was flat-only, no WebXR.
- SteamOS 0.5, released to all users on Dec 1, 2026, enabled WebXR in Chromium 157 and later, moving it from beta to stable.

Implication: Frame on older SteamOS will report `canVR === false`. Frame on SteamOS 0.5+ with Chromium 157+ will report `canVR === true`. The UA may look like ordinary Linux Chromium. The only reliable signal is the WebXR capability check, not the UA.

Also: the same Frame can be in desktop mode or VR mode. Do not cache `form` as permanent for the device. Re-check on page load and on `devicechange`.

### Apple Vision Pro / Future Headsets

Vision Pro runs visionOS / Safari, supports WebXR immersive sessions in visionOS 2.0+, and does not contain Quest / Pico tokens. Treat it the same way: brand label if you can detect `vision pro` / `visionos`, otherwise generic `headset` if `canVR` is true and it is not a phone.

Android XR headsets (e.g. Samsung Galaxy XR class devices) may look like Android phones in the UA plus `canVR === true`. Do not force them to `phone` just because they say Android. If `canVR` is true and there is a VR / XR hint in UA or model, prefer `headset` / `standalone-vr` over `phone`.

## Implementation Spec

### Step 1: Gather signals

```js
const ua = navigator.userAgent || '';
let model = '';

try {
  if (navigator.userAgentData?.getHighEntropyValues) {
    const hints = await navigator.userAgentData.getHighEntropyValues([
      'model',
      'platform',
      'platformVersion',
    ]);
    model = hints.model || '';
  }
} catch (e) {
  // Client Hints are optional. UA + WebXR still work.
}

const hay = (ua + ' ' + model).toLowerCase();
const isMobileUA = /mobile/.test(hay) && /android/.test(hay);
const hasVRToken = /\bvr\b/.test(ua);
```

Notes:

- Client Hints (`navigator.userAgentData.getHighEntropyValues`) may return an empty model, may be blocked, or may require HTTPS. Never throw if it fails.
- Chrome UA reduction / freezing means `navigator.userAgent` may be less specific over time. Do not depend on exact Chrome version or exact OS version.
- Lowercase the combined string once, then test against lowercase patterns.

### Step 2: Brand detection, in this exact order

```js
let brand = null;
if (/pico/.test(hay)) brand = 'pico';
else if (/quest|oculus/.test(hay)) brand = 'quest';
else if (/vision pro|visionos/.test(hay)) brand = 'vision-pro';
else if (/steam frame|steamframe/.test(hay)) brand = 'steam-frame';
```

- Pico first. See UA Reference.
- Do not test `oculusbrowser` alone to mean Quest. Pico includes `OculusBrowser/7.0` for compat.
- Do not test `like quest` alone. Pico includes that phrase.
- For model extraction, best-effort only. Example regexes, do not fail if they do not match:
  - Quest: `/quest\s*(2|3s|3|pro)/i`
  - Pico: `/pico\s*([^;\s]+(?:\s+\d+\s*ultra)?)/i` or simpler: if `hay` includes `4 ultra`, model is `PICO 4 Ultra`.
- If model extraction fails, leave `model` as the Client Hints model or empty. Do not invent a model.

### Step 3: Capability detection

```js
let canVR = false;
let canAR = false;

if (navigator.xr) {
  try {
    canVR = await navigator.xr.isSessionSupported('immersive-vr');
    canAR = await navigator.xr.isSessionSupported('immersive-ar');
  } catch (e) {
    // Treat as no XR.
  }
}
```

Notes:

- `isSessionSupported` returns a Promise. Await it.
- Check `immersive-vr` and `immersive-ar` separately. Support is not symmetric. Quest 3 and Pico 4 Ultra support both (passthrough AR). Quest 2 supports VR well, AR less so. A phone may support `immersive-ar` via ARCore but not `immersive-vr` as a headset.
- Do not call `requestSession` during detection. `requestSession` requires a user gesture and starts a session. Detection only calls `isSessionSupported`.
- If `navigator.xr` is undefined, `canVR` and `canAR` stay false.

### Step 4: Form classification

```js
let form = 'desktop';
if (brand === 'quest' || brand === 'pico') {
  form = 'standalone-vr';
} else if (canVR && !isMobileUA) {
  form = 'headset';
} else if (isMobileUA) {
  form = 'phone';
}
```

Edge: Android XR headset that reports `isMobileUA === true` but `canVR === true` and has an XR / VR hint. In that case, prefer `headset` / `standalone-vr` if any of these are true: `hasVRToken`, `hay` includes `xr`, `hay` includes `vision`, `brand` is not null. Implement this as an explicit override before the generic phone branch, and add a comment explaining why.

```js
// Android XR exception: Android + immersive-vr + VR/XR hint => headset, not phone
if (isMobileUA && canVR && (hasVRToken || hay.includes('xr') || brand !== null)) {
  form = 'headset';
}
```

Place this override in a clearly named block so a future maintainer can adjust it when Android XR UAs stabilize.

### Step 5: Re-check on device change

```js
if (navigator.xr) {
  navigator.xr.addEventListener('devicechange', async () => {
    const next = await detectDevice();
    // Update UI state: show / hide Enter VR button, update form, etc.
    // Do not auto-enter VR on devicechange.
  });
}
```

- Call `detectDevice()` at startup, then again on `devicechange`.
- Do not auto-enter VR on `devicechange`. Only update button visibility / defaults.

### Step 6: Manual override for testing and mis-detects

Support URL params and localStorage:

- `?device=quest`
- `?device=pico`
- `?device=headset`
- `?device=standalone-vr`
- `?device=phone`
- `?device=desktop`
- `?device=flat` => force flat UI, hide Enter VR button, but still report real detection in console
- `?device=auto` => clear override, use real detection

Implementation:

- Read `new URLSearchParams(location.search).get('device')` first.
- If present and valid, override `form` (and `brand` if it maps to a brand). Store in `sessionStorage` so navigation keeps it for that tab, but do not persist across sessions by default.
- Also support `?xr=off` to force `canVR = false` / `canAR = false` for testing flat UI.
- Log the override to console so it is obvious when testing.

This override is required for future devices. A user with a headset you have not seen yet must be able to force `headset` without a code change.

## What NOT To Do

- Do not check only `navigator.userAgent.includes('Android')`. Quest, Pico, and phones all have Android in their stack.
- Do not check only `screen.width`, `screen.height`, `window.innerWidth`, touch points, or `matchMedia('(pointer: coarse)')`. Phones in landscape, tablets, and headsets overlap on all of these.
- Do not check only `OculusBrowser` or `Quest`. Pico spoofs both for compat.
- Do not check only `PicoBrowser`. Future Pico browsers may change the token, and other headsets will not have it.
- Do not hardcode an exact UA string for Steam Frame, Vision Pro, or any future device. There is no stable published UA to match, and it will change.
- Do not assume `canVR === true` means standalone. Desktop Chrome with a PC VR headset connected also returns true. Use `standalone-vr` only for known standalone brands. Use `headset` for the generic case.
- Do not assume `canVR === false` means never VR. Frame on old SteamOS, a headset in desktop mode, or HTTP (no secure context) will all report false. Re-check later.
- Do not auto-request an XR session on load. Always require a click / tap on Enter VR.
- Do not block the page if detection throws. Wrap Client Hints and WebXR calls in try / catch and fall back to flat UI.

## UI Branching

Detection is only useful if UI uses the contract, not the raw UA.

Suggested branching:

- `form === 'phone'` => Default flat UI, portrait-friendly, large tap targets, no Enter VR button unless `canVR` is true and user explicitly wants Cardboard-style VR. Default to flat.
- `form === 'standalone-vr'` or `form === 'headset'` => Default flat UI in the browser panel (headset browsers show web pages as a flat panel by default), plus a visible Enter VR button if `canVR` is true. Offer a large-screen / cinema layout if the app has one. Do not force immersive mode.
- `form === 'desktop'` => Default flat UI. If `canVR` is true (PC VR connected), show Enter VR button as an option.
- `canAR === true` => Offer passthrough / AR mode as an option if the app supports it. Do not make AR the default unless the feature is explicitly AR-first.
- Always provide a manual toggle: Flat / VR, even if detection says the device cannot do VR. The toggle can show a helpful message if `canVR` is false.

Example:

```js
const info = await detectDevice();

if (info.canVR) {
  showEnterVRButton();
} else {
  hideEnterVRButton();
  // Still show flat UI. Do not show an error page.
}

if (info.form === 'phone') {
  applyPhoneLayout();
} else if (info.form === 'standalone-vr' || info.form === 'headset') {
  applyHeadsetLayout(); // larger default panel, landscape-friendly, bigger text
} else {
  applyDesktopLayout();
}
```

## Logging / Telemetry (for Future Devices)

When `form === 'headset'` and `brand === null`, log the detection result (anonymized UA, model, canVR, canAR) to console and, if the app has telemetry, to the telemetry endpoint. Do not log user identity, room IDs, or voice data.

Purpose: when a new headset ships, you will see its UA in logs and can add a brand mapping without guessing.

Console format:

```js
console.log('[detect] form=%s brand=%s model=%s canVR=%s canAR=%s ua=%s',
  info.form, info.brand, info.model, info.canVR, info.canAR, info.ua);
```

Add a debug flag: `?debug=device` should print the full detection object to console and show a small on-page badge with `form / brand / canVR`. This makes QA on a real headset fast.

## Testing Plan

### Manual test matrix

Test each row in a real browser if possible, otherwise with UA override + WebXR emulator.

| Device | Expected form | Expected brand | Expected canVR | Expected canAR |
| --- | --- | --- | --- | --- |
| Android phone, Chrome | phone | null | false (usually) | may be true |
| Meta Quest 2, Quest Browser | standalone-vr | quest | true | false / true depending on OS |
| Meta Quest 3 / 3S, Quest Browser | standalone-vr | quest | true | true |
| Pico 4, Pico Browser | standalone-vr | pico | true | true |
| Pico 4 Ultra, Pico Browser | standalone-vr | pico | true | true |
| Steam Frame, Chromium 157+ on SteamOS 0.5+ | headset | steam-frame or null | true | may be true |
| Steam Frame, older SteamOS / older Chromium | desktop or headset | steam-frame or null | false | false |
| Desktop Chrome, no headset | desktop | null | false | false |
| Desktop Chrome, PC VR headset connected | headset | null | true | false / true |
| Unknown future headset, WebXR capable | headset | null | true | varies |

### How to test without hardware

- Use Chrome DevTools device emulation to override UA, but remember DevTools does not provide real `navigator.xr`. Use it only to test UA parsing, not WebXR.
- Use the WebXR Emulator extension / Immersive Web Emulator to fake `navigator.xr` and `isSessionSupported`. Test that Enter VR button appears when `canVR` is true and hides when false.
- Use URL overrides: `?device=pico`, `?device=quest`, `?device=headset`, `?device=phone`, `?device=flat`, `?xr=off`.
- Test on HTTP vs HTTPS. On HTTP, `navigator.xr` should be missing and the app must still load flat. Do not treat HTTP as a bug in detection, treat it as a deployment requirement.
- Test `devicechange`: connect / disconnect a headset (or toggle the emulator) and verify the UI updates without a reload and without auto-entering VR.

### Unit tests to write

- Pico UA containing `OculusBrowser/7.0` and `like Quest` => brand `pico`, not `quest`.
- Quest UA containing `Quest 3` => brand `quest`, form `standalone-vr`.
- Phone UA containing `Android` + `Mobile`, no VR token => form `phone`, brand null.
- Unknown UA + mocked `canVR === true` + not phone => form `headset`, brand null.
- Unknown UA + mocked `canVR === false` + not phone => form `desktop`.
- `navigator.xr` undefined => `canVR === false`, `canAR === false`, no throw.
- `getHighEntropyValues` throws => detection still completes via UA + WebXR.
- URL override `?device=pico` forces `form === 'standalone-vr'`, `brand === 'pico'` even if UA is desktop.
- URL override `?xr=off` forces `canVR === false`.

## Acceptance Criteria

Sub-agent is done when all of these are true:

- [ ] One module exports `detectDevice()` with the exact return contract above.
- [ ] Pico is checked before Quest. Unit test proves Pico UA with `OculusBrowser/7.0` maps to `pico`, not `quest`.
- [ ] `detectDevice()` never throws, even if Client Hints fail, `navigator.xr` is missing, or `isSessionSupported` rejects.
- [ ] `detectDevice()` is called on startup and again on `navigator.xr` `devicechange`.
- [ ] Enter VR button is shown only if `canVR === true`. Clicking it calls `requestSession('immersive-vr')` from a user gesture, not during detection.
- [ ] Flat UI works on phone, desktop, and headset, with or without WebXR.
- [ ] URL overrides `?device=...` and `?xr=off` work and are logged to console.
- [ ] Steam Frame on SteamOS 0.5+ / Chromium 157+ maps to `headset` (or `steam-frame` if UA contains it), not `desktop`, via the `canVR` path, not via a hardcoded Frame UA.
- [ ] Unknown future headset with `canVR === true` maps to `headset`, not `desktop`.
- [ ] `?debug=device` prints the full detection object and shows form / brand / canVR on screen for QA.
- [ ] No code outside the detection module reads `navigator.userAgent` directly for device branching. All UI code uses the `detectDevice()` result.

## Files / Integration Notes

- Put detection in one file, e.g. `src/detectDevice.js` or `src/lib/detectDevice.js`, depending on the project layout. Do not duplicate UA regexes in other files.
- Import it once at app startup, store the result in app state, update state on `devicechange`.
- If the project already has a device / platform helper, replace its UA-only logic with this module, or make that helper delegate to this module. Do not keep two competing detectors.
- Keep the brand map at the top of the file as a small, editable table so a future headset is a one-line change, not a refactor.

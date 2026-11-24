# RedProof Voice: voice engine

Files: `app/server.mjs`, `app/lib/voice/**`, `app/public/worklets/**`, `app/components/voice/VoiceConsole.tsx`.

## Tested end to end (`npx tsx lib/voice/selftest.ts`)

These ran against real Vertex AI, using macOS `say` speech (Rishi, Lekha, Vani) sent as 16 kHz PCM. The run went: in-process WebSocket → bridge → Gemini Live → PDP → store.

| Check | Result |
|---|---|
| Live model / location | **`gemini-3.8-live` @ `asia-south1`**: setup ≈ 0.3 s, first audio for a text prompt 341 ms. `us-central1` also works (≈ 700 ms). `global` returns 404. `gemini-live-2.5-flash-native-audio` works only in us-central1 (≈ 810 ms). |
| TTFA (end of user speech → first agent audio, measured on the server) | Direct answer: **521 to 605 ms**, and 540 ms when the agent says "ek second" before a tool call. Tamil/Tanglish: 912 ms. Answers that need tools: 1.05 to 1.48 s (1 or 2 tool calls included). |
| Mid-sentence interruption | `interrupted` arrives **40 ms** after the client barge-in. Playback is flushed and the transcript gets a "—" marker. The next answer's TTFA was 537 ms. |
| Code-switching | Hinglish in Roman script, Hindi (Lekha), and Tanglish (Vani: "Vanakkam, en card kaanom…"). The agent replies in the caller's language, and the guard tags the language as `hi-en` or `ta-en`. |
| Real backend actions | `get_emi_schedule`, `lookup_account` (with PII masked), `block_card` (read-back first, then the card was blocked: KF-BLK ref), `update_contact` (held for human approval), and `get_governance_summary` from the Command Centre. All go through `lib/store.ts`. |
| PDP | ALLOW / REDACT (P-07) / STEP_UP (P-05 read-back, P-06 OTP, P-08 turn-level) / ESCALATE (P-04) / BLOCK (P-01 OTP, P-02 injection, P-03 third-party). Every step is published to the bus and appended to the audit ledger. |
| Human-in-the-loop | Fake branch manager → the guard scores risk 95 with an authority claim → `update_contact` ESCALATE → `store.approvals.create` → the officer denies → `[SYSTEM UPDATE]` is injected → Sahayak tells the caller and offers a branch visit. Spoken updates are queued until the agent finishes its sentence. |
| Live Guard | Default is `gemini-3.5-flash`, with requests hedged across `global` and `asia-south1`. The audio is capped at the last 10 s and the JSON shape is given in the prompt. Measured latency is **3.3 to 5 s, sometimes up to 10 s**. It runs async and never blocks the voice loop. Read-only tools don't wait for it; risky writes wait at most 1.5 s. |
| Auth | ADC works now. If ADC is missing, it falls back to `gcloud auth print-access-token` (dev only). See `lib/voice/auth.ts`. |

### Guard model choice
- `gemini-4-hydrogen` with audio and the schema took 3.7 to 11 s and sometimes timed out. It rejects `thinkingBudget`; LOW is the lowest thinking level it accepts.
- `gemini-3.8-flash` took 3.6 to 10 s.
- `responseSchema` (constrained decoding) was **3 to 10× slower** on these models: 4 to 17 s, against ≈ 1.6 s without it.
- So the default is `GUARD_MODEL=gemini-3.5-flash` with the schema in the prompt, and the output is validated and clamped in code.
- To switch back: set `GUARD_MODEL=gemini-4-hydrogen` and/or `GUARD_STRICT_SCHEMA=1`.

### Turn-taking design
`?vad=client` is the default. The browser VAD sends `activityStart` / `activityEnd`, and Gemini's automatic VAD is turned off; this is what gets TTFA to about 0.5 s. With `?vad=server`, Gemini's own VAD is used instead. It is more robust to noise, but TTFA was ≈ 1.2 s because its end-of-speech detection alone takes ≈ 750 ms. The noise demo can use either mode.

## How to run
```bash
cd app
node server.mjs                         # dev: Next + ws://localhost:3000/ws/live?agent=command|sahayak&scenario=emi&vad=client
npm run build && NODE_ENV=production node server.mjs
npx tsx lib/voice/selftest.ts           # all scenarios: guard emi bargein card escalate command
npx tsx lib/voice/selftest.ts emi bargein
SELFTEST_URL=ws://localhost:3000/ws/live npx tsx lib/voice/selftest.ts emi   # against the running server
DEBUG_VOICE=1 ...                       # logs each Live message and turn/latency state
npx tsx lib/voice/probe.ts live|guard   # test which models work in which locations
```
Environment variables:
- **Models:** `LIVE_MODEL` (gemini-3.8-live), `LIVE_LOCATION` or `GOOGLE_CLOUD_LOCATION` (asia-south1), `GUARD_MODEL`, `GUARD_LOCATION`, `GUARD_HEDGE_MS`.
- **Turn detection:** `VAD_MODE`, `VAD_SILENCE_MS`.
- **Approvals and policy:** `APPROVAL_TIMEOUT_MS` (60000), `PDP_GUARD_WAIT_MS`.
- **Voices:** `SAHAYAK_VOICE` (Aoede), `COMMAND_VOICE` (Charon).

## Protocol (`/ws/live`)
- **Browser → server, audio:** binary PCM16 LE at 16 kHz in 20 ms frames.
- **Browser → server, control (JSON):** `{type:"vad",state:"start"|"end",silenceMs}` (silenceMs is the VAD hangover, so the server can backdate end-of-speech), `{type:"bargein"}`, `{type:"noise",on,kind,snrDb}`, `{type:"text",text}`, `{type:"stop"}`.
- **Server → browser, audio:** binary PCM16 at 24 kHz.
- **Server → browser, events (JSON):**
  - Every `TraceEvent` (the same objects that are published on the bus).
  - `{t:"ready",sessionId,callerId,model,location,voice,guardModel,vadMode,scenario,account}`
  - `{t:"state",state}`, `{t:"flush"}`, `{t:"resumed"}`, `{t:"error"}`
  - `approval_request` / `approval_result`: the store publishes these to the bus; the bridge only forwards them to the browser.
- Session resumption (handle), goAway reconnect and context-window compression are configured. Resumption has not been exercised in a test.

## Known limits
- Guard latency (3–10 s) varies with the service; it is async by design. Try `GUARD_MAX_AUDIO_SEC=6` to shorten it.
- `vad=server` mode under heavy noise and session resumption after `goAway` are configured but not yet covered by a self-test.

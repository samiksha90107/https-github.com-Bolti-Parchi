# Bolti Parchi — the prescription that speaks

**Theme: Healthcare access.** Millions of elderly, non-literate and visually impaired patients, and migrant workers, can't read their prescription. Bolti Parchi calls them on the keypad phone they already own, at every dose, in their own language. Each medicine is named by the raised dots on its packet ("do bindu wali goli"), not by a name they can't read. Patients answer by speaking ("हाँ, ले ली") or by pressing 1, 2 or 3.

Calls work in 13 languages: Hindi, Hinglish, Bangla, English, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi, Urdu and Odia.

## Run it

**With Docker (one command):**

```bash
docker compose up --build
```

Open **http://localhost:3000**. No keys are needed: the app starts on its main screen and works fully.

**Without Docker** (Node 18 or newer, no install needed):

```bash
node server.js
```

**Optional AI reading.** Copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. Claude then reads free-form dictation and understands unusual replies. Without a key the app shows "key not set" and uses its built-in reader and answer lists.

| Variable | Needed? | What it does |
|---|---|---|
| `PORT` | No (default 3000) | Port the app listens on |
| `ANTHROPIC_API_KEY` | No | Turns on AI reading of dictation and unusual replies |
| `ANTHROPIC_MODEL` | No (default `claude-haiku-5-5`) | Which Claude model to use |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` | No | Ring real phones (see below). Without them: "phone: key not set" |
| `PUBLIC_URL` | No | Public https address Twilio calls back. Empty = the address you open the app on |
| `PHONE_ALLOW` | Recommended with Twilio | Comma-separated numbers that may be called, e.g. `+919876543210` |

## Real phone calls (optional)

The same call can ring a real mobile. The app still runs every step (notices, 1-2-3 choices, double confirmation, 108). `phone.js` passes each line to Twilio, which speaks it on the phone, and sends the patient's key presses and speech back. Missed-dose and emergency alerts can ring the family member's real phone too.

1. **Twilio account, upgraded.** A free trial can't run its own call steps, so add credit. Buy a US number (calls to India must come from a non-Indian number). Indian mobiles cost about $0.05 a minute.
2. **Keys.** Copy `.env.example` to `.env`. Fill `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM` (your Twilio number) and `PHONE_ALLOW` (your own number).
3. **Start the app:** `docker compose up --build`.
4. **Give it a public address** so Twilio can reach it, e.g. a free Cloudflare tunnel: `cloudflared tunnel --url http://localhost:3000`. Open the `https://….trycloudflare.com` address it prints. Or deploy to any host and set `PUBLIC_URL`.
5. **In the app:** Settings → add the patient's phone number (and the family member's), then tick **Ring a real phone** and press **Next dose call**. Answer on the phone and speak, or press 1, 2 or 3. Press 9 to hear a line again.

Voices: Hindi, Hinglish and English use Twilio's Aditi voice; Bangla, Tamil, Telugu, Marathi, Gujarati, Kannada, Malayalam, Punjabi and Urdu use Google voices. Odia has no phone voice yet, so those calls use the English lines. Requests from Twilio are checked with its signature.

## The 3-minute demo
The patient keeps an ordinary keypad phone. It only does what a basic phone can: it rings, shows "Bolti Parchi" and the call time, and takes key presses. It also has a call log and contacts. What the patient hears appears as subtitles under the phone. Doctor, pharmacy and family/ASHA work on the plain clinic page beside it. The "Try the full flow" list has a **Go** button for each step.

1. **Doctor**: tap the Metformin sample ("subah, shaam aur raat": three calls a day), or speak. Check the read-back and tap **Verify and send**. The *Metfomol* sample shows the "Metformin or Metoprolol?" check.
2. **Doctor → Amoxicillin → Stop** (tap twice): stopped and verified. Nothing reaches the patient before this.
3. **Pharmacy**: give Metformin two dots. Patterns already in use are locked.
4. **Next dose call**: Shanti's phone rings. Press the green key. The call opens by telling her every stopped medicine in one sentence (nothing to press), then each dose with the choices "1 ले ली, 2 बाद में, 3 नहीं ली". She speaks or presses a key. Every answer is repeated back ("आपने 1 दबाया, यानी: हाँ, ले ली। सही है?") and recorded only after a yes. Press 9 to hear a line again.
5. **Shanti calls with a question** (Names → Bolti Parchi): "Raat ko kaunsi goli hai?" is answered from the verified prescription; "Sar dard hai…" goes to the pharmacist. The app never gives medical advice.
6. **Missed doses**: two in a row and Ramesh's phone rings. The ASHA worker is called if he doesn't answer.
7. **Noisy line**: low confidence or 5 s of silence gets "Maaf kijiye, phir se boliye" once, then keys only. Emergency words ("seene mein dard") get "Turant 108 par call kijiye" and alert the family.

## How it's built (about 2,700 lines written for this hackathon)

| File | Lines | What it does |
|---|---|---|
| `src/logic.js` | 465 | Rules: dictation → prescription rows, medicine-name check, numbers in words, answer matching by meaning, spoken lines, scheduling, question safety |
| `src/langs.js` | 552 | Nine added languages: every spoken line, answer words and question words in each script |
| `src/engine.js` | 746 | The call: ring → greet → medicine → 1-2-3 choices → listen → confirm → record. Noise, retries, missed doses, family alerts, 108. Speech, AI and real-phone adapters. Adding and removing patients |
| `src/app.js` | 503 | Screens: the basic phone, subtitles, clinic page (doctor, pharmacy, family/ASHA, add a patient) |
| `src/styles.css` | 166 | Look of the phone and the page |
| `server.js` | 69 | Serves the app on port 3000; optional AI with a key, "key not set" without |
| `phone.js` | 173 | Optional real calls: passes each line to Twilio and brings key presses and speech back |

- **Speech:** the browser's Web Speech API, behind one adapter. Swapping it for Bhashini covers all 22 scheduled languages.
- **Safety:** the AI only reads dictation and classifies replies. Patients only ever hear fixed sentences filled in from the doctor-verified prescription.
- **Patients:** Shanti and Sujata are demo patients. **+ Add patient** on the clinic page adds your own (name, own-script name, age, language, family member, ASHA worker); a new patient starts with no medicines. Settings can rename or remove a patient.
- **Next check-up:** the doctor sets the date on the Doctor card. The patient hears it once a day at the end of a call, in their own language ("याद रखिए, आपकी अगली जाँच मंगलवार, 15 दिसंबर को है।").
- **Tests:** run `npm test` for about 700 automatic checks across all 13 languages.
- **Rebuild:** `npm install && npm run build` regenerates `index.html` from `src/`.

## Submission checklist
- [x] Public GitHub repo
- [x] `docker-compose.yml`: `docker compose up` starts the app
- [x] Port 3000 shows the app, not a server default page
- [x] Starts on its main screen with no secret keys; AI shows "key not set" without one
- [x] `.env.example` provided; the app starts without a `.env` file
- [x] Own code written during the hackathon (about 2,700 lines)

MIT licence.

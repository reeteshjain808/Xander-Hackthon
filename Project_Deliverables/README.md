# Project deliverables

| File | What it is |
|---|---|
| `Insurance_AI_Dashboard_Presentation.pptx` | 21-slide presentation (16:9) in 8 sections, with speaker notes on every slide |
| `Insurance_AI_Dashboard_Demo.mp4` | 2 min 25 s narrated demo video: 1920×1080 H.264 at 25 fps, AAC stereo, spoken narration plus matching on-screen captions |
| `screenshots/` | The 14 real application screenshots used in the deck, plus `live-data.json` (the API figures behind the slide charts) |
| `tools/` | Scripts that regenerate and check the deck, generate the narration and encode the video |

## How they were made

* **Everything shown is the running application**: the packaged build in Production mode, against the SQL Server at 192.168.92.172, signed in as `demo.admin`. Nothing is mocked or drawn.
* **Figures are live values from the seeded demo dataset**, fetched from the API at capture time (e.g. 141 default records, 368 active accounts, 79.6 % compliance).
* **Narration**: 21 lines (`frontend/e2e/deliverables/narration.json`), spoken by the Windows "Microsoft Zira" voice through the offline Windows text-to-speech engine (`tools/tts`). No text was sent to any online service. Loudness is normalised to about −16 LUFS.
* **Video**: driven by Playwright in Microsoft Edge (`frontend/e2e/deliverables/record-demo.ts`) and captured with the Chromium screencast. Each line's caption appears when its audio starts, and the next step waits until the line has been spoken. The start time of every line is logged (`cues.json`), and `tools/encode-video.js` places the audio frame-accurately (libx264 CRF 18, AAC 192 kb/s).
* **Sequence**: title → sign-in → dashboard → the four reports (with chart drill-down and a business-unit filter) → AI analysis → AI assistant with a follow-up question → voice search → Excel / Analytics PDF / CSV downloads → closing card.
* **Screenshots**: `frontend/e2e/deliverables/capture-screens.ts`.

## Limitations (also stated in the deck and in the video)

* **AI runs in demo mode.** No Anthropic API key is configured on this server, so the built-in deterministic parser interprets requests. All data still comes from the database. Configure `ANTHROPIC_API_KEY` / `Ai:ApiKey` for live Claude answers.
* **Voice search is typed in the video.** Speech recognition runs in the browser and needs a microphone, which an automated screen recording cannot provide. The request is typed into the same editable "recognised text" box.
* **The narrator is a standard Windows voice**, not a human recording. There is no background music.
* **The deck was not opened in PowerPoint here** (neither PowerPoint nor LibreOffice is installed on this machine). It was checked in three ways:
  * strict XML parsing of every part;
  * relationship, content-type and bounds checks;
  * a Calibri render of every slide in Edge (`tools/verify-pptx.js`, `tools/preview-pptx.js`).

  Charts are native PowerPoint charts and are not drawn by that preview.

## Regenerate

With the packaged app running (e.g. `build\run.cmd`, or under `/Reportinsights`):

**1. Screenshots and live data.** From `ReportingDashboard\frontend`:
```powershell
npx tsx e2e/deliverables/capture-screens.ts http://localhost:5200/Reportinsights ../Project_Deliverables/screenshots
```

**2. Narration audio.** From `ReportingDashboard\Project_Deliverables\tools\tts`; this writes `<id>.wav` files and `durations.json`:
```powershell
dotnet run -c Release -- ..\..\..\frontend\e2e\deliverables\narration.json <narration folder> Zira 1.08
```

**3. Record the walkthrough.** From `ReportingDashboard\frontend`:
```powershell
npx tsx e2e/deliverables/record-demo.ts http://localhost:5200/Reportinsights <work folder> <narration folder>
```

**4. Encode video and narration.** From `ReportingDashboard\Project_Deliverables\tools`:
```powershell
node encode-video.js <work folder> <narration folder> ..\Insurance_AI_Dashboard_Demo.mp4
```

**5. Rebuild the deck.** From `ReportingDashboard\Project_Deliverables\tools`:
```powershell
npm install
```
```powershell
node build-deck.js ..
```

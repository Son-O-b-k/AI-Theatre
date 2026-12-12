# AI Theatre

Ask it to teach you something and it writes an animated, narrated SVG lesson. Theatre.js animates it, and you can keep editing it.

- **Teach me**: the AI plans a lesson of as many chapters as the topic needs (one for a single idea, usually up to six), then writes each chapter as its own scene.
- **One scene**: a single animated explainer.
- **Refine**: rewrite the selected scene from a follow-up prompt.

Scenes stream in as they are written: elements appear on the stage while the model is still typing.

## Run

```sh
npm install
cp providers.example.json providers.json   # optional, edit to taste
cp .env.example .env                         # optional: database, payment and AI keys
npm run dev                                  # http://localhost:5173
```

The app asks you to create an account. The **first** account created takes over any lessons made before accounts existed (`data/projects/`).

The landing page is at `/` (`src/landing/`) and the app at `/app`. The landing page's example lesson is `src/landing/example.json`, with its narration in `public/example/`.

`npm run build && npm start` serves the built app and API together on port 8787.

## Run with Docker

`Dockerfile` builds one image (the page and the API; about 1 GB, most of it the voice model's runtime).
`compose.yaml` runs it next to a Postgres and a Traefik that run separately on the same machine:

```bash
cp .env.example .env        # set at least PUBLIC_URL and DATABASE_URL
mkdir -p config && cp billing.example.json config/billing.json   # your payment settings (required in production)
docker compose up -d --build                                     # http://localhost:8787
```

- Settings are read from `.env` as `${NAME}`. A required one that is missing stops `docker compose up`
  with a message saying what to set. (Compose's own syntax: `${{ NAME }}` is Railway's and GitHub
  Actions', and Compose refuses it.)
- `config/` (or `CONFIG_DIR`) is mounted read-only at `/config`: `billing.json`, and `providers.json`
  with `PROVIDERS_FILE=/config/providers.json` if you have your own.
- Lessons, recordings, exports and the downloaded voice model are kept in the `data` volume; the
  database lives with Postgres. The app joins the database's Docker network (`DB_NETWORK`, default
  `db`) and connects with `DATABASE_URL`, e.g. `postgres://postgres:<password>@pgbouncer:5432/app`.
- Traefik runs separately on the same machine and serves the app over https. The app joins its Docker
  network (`TRAEFIK_NETWORK`, default `traefik`; create it with `docker network create traefik`) and
  labels itself for `APP_DOMAIN` (and `APP_DOMAIN_2`, a second address, if set); set `TRAEFIK_ENTRYPOINT` and `TRAEFIK_CERTRESOLVER` to your Traefik's
  names. Port 8787 is open to the machine itself only. `/healthz` answers `ok`.
- The admin dashboard is deployed on its own (Vercel) and reaches the app over https.
- `.github/workflows/deploy.yml` deploys on every push to `pi`: over SSH it clones the repo on the
  server (or pulls it), then runs `docker compose up -d --build` there. Its secrets are at the top.

## Using it

- **Home**: ask a question. **Full lesson** plans as many chapters as the topic needs and writes them one by one; **Single scene** writes one.
- **Source**: attach a PDF, Word (.docx) or text file, or paste long text into the box, and the lesson is taught from it rather than from what the model already knows. The server reads the document's text (`server/sources.ts`) and keeps nothing; the text goes to the model with the outline and every chapter, so it is capped at about 3,000 words (`MAX_SOURCE_CHARS`) and a lesson with a long source uses more of the allowance. With Ollama, the model's context length must be large enough to hold it (`OLLAMA_CONTEXT_LENGTH`).
- While chapters are being written, the panel on the right shows the outline. Click the chapter marked *Writing now* to watch it being drawn live, or watch a finished chapter in the meantime.
- **Playback**: chapters play one after another. The progress bar has a tick for each narration line. The space bar plays and pauses. Click any line in **Transcript** to jump to it, or press **Edit** there to change the narration.
- **Change chapter** (the prompt under the player) asks the AI to revise the chapter on screen. **Add chapter** appends one.
- The **speaker** button picks the narration voice for the lesson: one of the recorded voices, the browser's own voice, or off. New chapters are recorded with the voice you chose last.
- The **⋯** menu holds the soundtrack, **Edit keyframes** and exports. **Edit keyframes** opens Theatre Studio on the current chapter's timeline and moves the stage clear of Studio's panels; **Done** keeps your edits.
- **Pictures**: add your own photos, screenshots or diagrams, or search Openverse for openly licensed ones that may be used commercially and changed (their author and licence are shown on the picture). Describe each picture and click it to name places in it ("nucleus", "cell wall"): the AI cannot see pictures, so it works from those words. It shows a picture as a framed photo or as a sketch that draws itself in, pins labels to the named places, and zooms in on them while the rest of the board steps aside. Pictures are stored once by content (`data/images`, `server/images.ts`), scaled down past 1920 px, served publicly like narration so share pages, embeds and exports show them, and removed a week after nothing uses them. Set `IMAGE_FETCH_CONTACT` to include Wikimedia Commons in searches.
- **Who it is for**: "New to this" (the default), "Some experience" or "Expert", chosen with the language and shape. For someone new the AI explains every technical word in everyday words when it first appears, with an everyday comparison and short sentences; the voice speaks about 20% slower and each step rests a moment. An expert lesson uses the field's terms and goes further. The player's **⋯** menu also has a speed control (0.75×, normal, 1.25×) for any lesson.
- **Look**: chalkboard (the default) or marker on black, with hand-lettered capitals (Gochi Hand, SIL Open Font License, shipped with the app and the exports). Chosen from the player's **⋯** menu; it changes how chapters are drawn, never their layout or timing, so fine-tuned motion is kept.
- **Shape**: a lesson is landscape (16:9), vertical (9:16, for Shorts, Reels and TikTok) or square (1:1). Pick it next to the language when starting a lesson (the last choice is remembered), or change it from the player's **⋯** menu, which lays every chapter out again (fine-tuned motion is dropped, after asking). The AI is told the stage's shape, the layout engine fits each board to it (flows run downwards on a tall stage), and the share page, embed code and MP4 follow it. Stages are 1280×720, 720×1280 and 1080×1080 (`STAGES` in `src/scene/schema.ts`).
- **Layout**: the drawing is a fixed-size canvas in the lesson's shape, scaled as a whole to fit the window, like a video. Side panels make room so the stage stays readable: the library becomes a drawer below 1600px, and the chapter panel moves under the player below 1200px. The header has theatre mode (player only, Esc to leave) and a toggle for the chapter panel. On a phone, use landscape and fullscreen.

## Pi Network

This copy of AI Theatre runs as a Pi app: people sign in with Pi and pay in Pi.

- **Sign-in** (`server/routes/auth.ts`, `src/pi.ts`, `src/components/PiSignIn.tsx`): the Pi SDK's `Pi.authenticate` gives the browser an access token; the server asks Pi's API whose it is (`GET /v2/me`) and signs them in, making the account and its workspace the first time (`piSignIn` in `server/accounts.ts`). Email, password and single sign-on are off unless `EMAIL_LOGIN=true`, because Pi apps must sign in with Pi only.
- **Plans** have a fixed price in Pi (`piPrice` in `shared/plans.ts`). A payment buys a month or a year; there are no renewals (Pi's subscriptions are Testnet-only), so the plan is `prepaid` until a date. Paying for the same plan again adds time; a higher plan starts now and keeps the value of the days left; a lower one waits until the higher one ends.
- **Payments** (`server/pi/payments.ts`, `src/components/PiBillingDialog.tsx`): `Pi.createPayment` → the server checks the payer, the plan and the amount against the price list and approves it → the person signs → the server completes it with the transaction id and only then grants the plan, exactly once however often the SDK retries. A payment left half-way is finished at the next sign-in.
- **Settings** (`.env`): `PI_API_KEY` (the Server API Key from the Developer Portal), `PI_SANDBOX=true` for development on Testnet, `EMAIL_LOGIN`.
- **Developing**: register the app in the Pi Developer Portal (open `develop.pi` in Pi Browser), set its development URL, then open the Sandbox URL it gives you and authorise it from Pi Browser (Pi Utilities → Authorize Sandbox). The sandbox shows the app in an iframe, so its session cookie is cross-site: serve over HTTPS (localhost works in Chrome).
- The landing page works in any browser (PiNet links open it outside Pi Browser); only signing in needs Pi.

## Providers

`providers.json` lists any number of providers. There are two adapters:

| kind        | covers                                                                                 |
| ----------- | -------------------------------------------------------------------------------------- |
| `openai`    | anything with an OpenAI-compatible `/chat/completions` endpoint: OpenAI, OpenRouter, LM Studio, vLLM, Groq… |
| `ollama`    | the same adapter, defaulting to `http://localhost:11434/v1` with no key                 |
| `anthropic` | the Anthropic Messages API                                                             |

Each entry accepts `id`, `kind`, and optionally `label`, `baseUrl`, `apiKey` (a literal key or `env:NAME`), `models` (a fixed list; otherwise the provider's model list is fetched) and `maxTokens`. Keys stay on the server and never reach the browser. A hosted provider whose key is missing is not offered, and one that does not answer is left out of the model list.

**Default model.** People who do not choose a model get `AI_DEFAULT_PROVIDER` (an `id` from this file) with `AI_DEFAULT_MODEL`, set in `.env`; unset, the first provider that answers and its first model. People see it only as **AI Theatre**: the provider and model behind it are not shown, and the file's other providers are not offered to them. Lessons on it use the plan's monthly lessons.

**Their own key.** Under **Workspace → AI models** (or **+ Add your own key…** in the model list) a workspace owner picks a provider, pastes a key and presses **Connect**: the key is tried and the models it can use are listed. They can offer every model (new ones appear by themselves) or choose some. The model list then shows **AI Theatre** (included in the plan) and **Your keys**, and says under it who pays for the next lesson.

## How it works

```
prompt ─▶ server/lessons/jobs.ts  a job on the server, metered, streamed to the app as events
        ─▶ server/providers/     the model's answer, as a text stream
        ─▶ src/ai/generate.ts    parses JSON Lines as they arrive, then checks the result
        ─▶ src/scene/scene.ts    validated Scene: elements, layout, actions, narration
        ─▶ src/scene/compile.ts  actions → keyframes
        ─▶ src/scene/theatre.ts  keyframes → Theatre.js project state
        ─▶ src/stage/            Theatre drives SVG attributes directly; Player speaks the narration
```

- **Storyboard format** (`src/scene/schema.ts`). The AI never positions or times anything. It writes:
  - **boards** (screens) with a title and a layout: `row`, `column`, `grid`, `flow` (along the links), `cycle` or `tree` (top down along the links)
  - **positions**: any shape can be placed `below`, `above`, `left_of` or `right_of` another, so the AI designs arrangements no fixed layout covers (an app beside a table that fans out to four databases). Shapes on one side of the same shape line up, centred on it
  - **elements**: `box`, `circle`, `icon` (about 100 curated [Lucide](https://lucide.dev) icons), handwritten `text` notes, and `link` arrows
  - **teaching elements**: `illustration` (a two-colour drawing from the content library that sketches itself in), `chart` (bars grow in with real numbers), `counter` (counts up to a value), `timeline` (dated moments revealed left to right), `table` (revealed row by row) and `group` (a labelled frame around shapes: a dashed zone, or a window with a title bar; two side by side compare before and after). `tabs` (the options being compared, across the top of the board; the `tab` action lights another) and `chain` (a formula or pipeline read left to right, one step boxed). Shapes can carry a status badge (`mark`: ✓ ✗ ? !) and a tag under them (`chip`: "Acme · 50"), a drawing can be filled to a `level` that the `fill` action changes (a database filling up), and a link can be `blocked` (a ✗ on it)
  - **the creator's pictures**: `photo` (a picture given with the request, as a photo or a sketch), `pin` (a label on a named place in a photo) and the `zoom` action (moves in on a place, or back out); `src/scene/images.ts` fills in what the AI cannot know
  - **beats**: one or two spoken sentences, plus actions that happen while they are said (`show`, `hide`, `focus`, `highlight`, `pulse`, `travel`)

  An element mentioned again on a later board carries over and glides to its new place. The system prompt is in `src/ai/prompts.ts`.
- **Administration** (`server/admin/`). An admin API at `ADMIN_API_PATH` (default `/api/insider`; set your own) for the admin dashboard (its own repo, `ai-theatre-dashboard`): off unless `ADMIN_API_KEY_ID` and `ADMIN_API_SECRET` are set, and every request must be signed by the dashboard's server (HMAC over the method, path, time, a single-use nonce, the acting admin and the body; stale or replayed requests are refused, with the same 404 as a path that does not exist). It searches users and workspaces, suspends and unsuspends accounts (sessions end at once, sign-in is refused), re-sends verification, sets, extends and ends invoiced plans, and reports system health; every change goes into the `admin_audit` table. `npm run admin` keeps the command-line plan tools.
- **Landing page demos** (`src/landing/demos.ts`). Three short lessons written by hand in the scene language (everyday, science, money), so the landing page shows what the app draws without depending on a model. `npm run landing:demos` checks their layout, records their narration with the app's voice into `public/landing/`, and writes `src/landing/demos.json`; a test fails if a demo's text and its recording drift apart. The page rotates them, shows captions while muted, and gives visitors who prefer reduced motion a still frame.
- **Content** (`content/`, see its [README](content/README.md)). The icons, the illustrations and the lesson rules (as many chapters as the topic needs, usually 1–6, at most 20; at most 24 beats per chapter; a new board past 12 shapes) live outside the code. `npm run check:content` checks them, rebuilds every drawing from safe shapes only, and compiles them into `src/scene/library.generated.json`; `npm run preview:content` draws all illustrations into one picture.
- **Layout engine** (`src/scene/layout.ts`). Places every board: a uniform grid of cells sized to the largest shape (labels included), scaled to fit the safe area between the title and the captions. Notes go under the diagram, gaps leave room for arrows and their labels, and links bend around any shape they would cross. When shapes are placed relative to each other (or the layout is a tree), it builds a tree of branches at each shape's real size instead, keeps whole branches apart, and widens the gaps when the arrangement has to shrink so arrows stay long enough to read. Arrows to a group end at its frame. Drawings are trimmed to what is drawn (`scripts/content.ts`), so arrows meet the drawing itself.
- **Compiler** (`src/scene/compile.ts`). Turns beats into keyframes. A beat lasts as long as its narration (or its animations, if longer), boards replace each other, and anything declared but never shown appears when it becomes relevant.
- **Forgiving parser** (`src/scene/scene.ts`). Common model mistakes are repaired rather than rejected: invented element kinds, unknown colours, links written before their shapes, actions with extra fields, and ids that were used but never declared (drawn as labelled boxes). Anything still unusable is listed under the prompt.
- **Tests** (`npm test`). Stress boards (long rows, branching flows with back links, cycles, long labels, notes-only boards, charts, timelines, tables and groups) must have no overlaps, nothing off the stage, and no links crossing shapes. The tests also cover timing, carry-over, the lesson limits, the content check and round trips through the AI format and through Theatre.
- **Rendering** (`src/stage/`). Each frame only sets attributes on existing nodes, and an element's colour is a single `color` attribute that its parts inherit. `elements.ts` draws each kind; `SvgStage.ts` keeps the DOM in step and redraws links and group frames when the shapes they depend on move. Outlines and lines are hand-drawn with [rough.js](https://roughjs.com) using a fixed seed per element, so they look the same on every frame and in exported video; strokes are revealed by their measured length.
- **Voice** (`server/speech.ts`, `src/narration.ts`). Each narration line is recorded with [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M), a small open-source voice model that runs on the server's CPU, with no API key or fees. The model (~90 MB) downloads the first time a line is recorded. A line takes about a third of its spoken length to record. Recordings are cached by voice and text, so re-recording only does the lines that changed. Each beat is timed by its recording, so the voice and the animation stay in step. Lines without a recording (older lessons, or when the model cannot load) are read by the browser's speech synthesis instead.
- **Sound** (`src/stage/Player.ts`). The player plays each line's recording as its cue arrives. If a line is still playing when the next one is due, the timeline waits. **Add soundtrack** attaches a music or sound track that Theatre keeps in sync.
- **Editing** (**Edit** above the stage). The chapter editor (`src/components/editor/`) shows the chapter as its screens and steps: each step is one line of narration and what happens on screen while it is said ("Shows The Brain and User Info", "Sends a dot along The Brain → User Info"). Click anything on the stage, or its name in the panel, to change its label, colour, icon, drawing, numbers or chart values, or to remove it; add steps and add or remove what happens in them; click a step to see that moment. Every change is checked like AI output (`src/scene/edit.ts`), saved straight away, re-timed, and changed lines are recorded again. **Fine-tune motion** opens Theatre Studio for keyframe work; editing the chapter again resets that fine-tuning, because the timing is rebuilt.

Chapters made with an earlier format show a notice; **Change chapter** rewrites them in the current one.

## Accounts, plans and billing

Lessons, subscriptions and usage belong to a **workspace**; each account has its own, so people only see their own lessons. Sign-in is by email and password (scrypt hashes, httpOnly session cookies).

- **Email confirmation**: sign-up sends a link (`/app/verify`). Buying a plan needs a confirmed address, because receipts and payment problems go there.
- **Password reset**: "Forgot your password?" emails a link (`/app/reset`) that works once, for an hour, and signs out every other session. The answer never reveals whether an address has an account.
- **Teams**: a workspace has seats (from its plan, or the number in a Teams contract). The owner invites people by email (`/app/invite`); an invitation only works for the address it was sent to, holds a seat while pending, and lasts 7 days. Members share the library and the monthly lessons; only the owner manages people and the plan. Someone in several workspaces switches between them in the sidebar.
- **Invoiced plans**: Teams is sold by quote, so it is switched on from the command line, not through checkout:

  ```sh
  npm run admin -- set-plan owner@school.org teams --seats 10 --months 12 --name "Lagos Science School"
  npm run admin -- end-plan owner@school.org
  ```

### Plan features

Each plan lists what it `allows` in `shared/plans.ts`; the server checks that list (`server/features.ts`), the app hides or explains what is not included.

| Feature | Plans | Where |
| --- | --- | --- |
| Share links and website embeds | Creator, Pro, Teams | `server/shares.ts`; public pages `/s/<id>` and `/embed/<id>` use the viewer in `src/viewer/` |
| MP4 video with captions | Creator, Pro, Teams | `server/exports/video.ts`: frames drawn by the app's own `SvgStage` on a server-side DOM, sampled from the Theatre state (Studio edits included), rasterised with resvg in parallel worker threads, encoded with ffmpeg; narration mixed from the recorded clips |
| Premium voices and other languages | Pro, Teams | `server/speech.ts` (any OpenAI-compatible speech API, set in `.env`), `shared/languages.ts` |
| Brand colours and logo | Pro, Teams | `server/brand.ts`, `src/scene/brand.ts`: applied when lessons are shown, not stored in them |
| Your own AI key (OpenAI, Anthropic, Gemini, OpenRouter, Groq, Ollama, any OpenAI-compatible API) | All plans; Free 20 and Creator 150 lessons a month on it, Pro and Teams unlimited (`ownKeyLessons` in `shared/plans.ts`) | `server/workspace-providers.ts`: the key is checked and its models listed before saving; keys encrypted (`server/secrets.ts`); lessons on them use the own-key allowance, not the plan's lessons; in production, addresses on private networks are refused unless `ALLOW_PRIVATE_AI_URLS=true` |
| SCORM 1.2 export | Teams | `server/exports/scorm.ts`: the standalone viewer (`npm run build` makes `dist-player/player.js`), lesson and media in one zip; reports completion |
| Single sign-on | Teams | `server/sso.ts`: OpenID Connect (Google Workspace, Microsoft Entra, Okta…), code flow with PKCE, verified ID tokens, accounts and seats on first sign-in, optional "require SSO" |

Workspace settings (team, brand, AI models, single sign-on) are one dialog: **Workspace** in the sidebar.

### Email

All emails are in `server/email/templates/`: `layout.ts` is the shared frame (tables and inline styles, so it renders in every mail client), `index.ts` holds each email's words. `server/email/index.ts` sends them through SMTP when `SMTP_HOST` is set in `.env`, and otherwise writes them to `data/outbox/` and prints their links in the server log, so everything works before an email service is chosen.

**Plans** are defined once in `shared/plans.ts`: prices, monthly lesson allowance and features. The landing page, the app and the server all read that file. Usage is metered in AI tokens (the real cost) and shown as lessons: a typical five-chapter lesson is about 20,000 tokens, so changing or adding a chapter costs a fraction of one. The server checks the plan where money is spent: a lesson job only starts if the allowance covers it (a whole lesson for a new lesson, a quarter for a chapter or a change), a lesson stops between chapters once the allowance runs out, and `/api/speech` (recorded voices) needs a paid plan.

### Lesson jobs

Lessons are written on the server (`server/lessons/jobs.ts`), not in the browser: the app starts a job and follows its progress as server-sent events, including the live preview of the board being drawn. A job keeps going if the tab is closed. Every model call is metered as it happens. One job runs at a time per workspace.

The app stays the only writer of its projects, so the two never overwrite each other: each finished chapter is stored as a *delivery*, the app adds it to the project, saves, and then claims it. Deliveries that were not claimed (tab closed, connection lost) are collected the next time the project is opened, and a job still running is rejoined. The scene engine (`src/scene/`, `src/ai/`, `src/narration.ts`, `src/project.ts`) is plain TypeScript shared by the browser and the server.

**Billing** (`server/billing/`) is split so the payment service can be swapped:

| File | Job |
| --- | --- |
| `types.ts` | The `BillingProvider` interface: checkout, change plan, cancel, resume, parse webhook. |
| `providers/lemonsqueezy.ts` | Lemon Squeezy (merchant of record: cards, tax, invoices, discount codes, customer portal). |
| `providers/dev.ts` | A stand-in for development and tests: checkout completes instantly, no money moves. |
| `service.ts` | The rules, independent of the provider: proration, downgrades, grace periods, idempotent webhooks. |
| `entitlements.ts` | Pure functions: which plan applies now and what it allows. |
| `repo.ts` | The only billing code that knows SQL. |

The rules:

- **Upgrades** apply at once and charge the prorated difference now.
- **Downgrades** switch the price with no charge or credit; the customer keeps the higher plan until the paid period ends.
- **Cancelling** keeps access until the period ends; **resuming** undoes it.
- **Failed payments** keep access while the provider retries (`past_due`); access ends when the subscription expires.
- **Discount codes** are entered at checkout, applied by the provider and recorded with the subscription. **Yearly** plans cost 10 months.
- **Webhooks** are verified by signature and applied once, in a transaction: one that fails half-way is not marked handled, so the provider's retry gets another chance.

Without `billing.json` the dev provider is used, so the whole flow works locally. For real payments, copy `billing.example.json` to `billing.json`, fill in the Lemon Squeezy store and variant ids, put the keys in `.env`, and point the store's webhook at `https://<your site>/api/billing/webhook`. Another service (Paddle, Paystack, Stripe…) is one new file in `providers/` implementing `BillingProvider`, plus a case in `providers/index.ts`.

## Database

Accounts, billing and usage are in a SQL database, chosen by `DATABASE_URL`:

- **Unset**: SQLite in `data/app.db`, using Node's built-in driver. Nothing to install.
- **`postgres://...`**: Postgres, through `pg`.

Both sit behind the small async interface in `server/db/index.ts`, and the schema is created and upgraded on start from `server/db/migrations.ts` (append-only; versions are recorded in `schema_migrations`). The server tests run against either: `TEST_DATABASE_URL=postgres://... npx tsx --test --test-concurrency=1 server/**/*.test.ts`.

## Security notes

- Uploaded logos are served with a Content Security Policy that blocks scripts, so an SVG logo cannot run code.
- Video export uses the ffmpeg binary from `@ffmpeg-installer/ffmpeg` (ffmpeg 4). It only reads our own recordings and soundtracks that a workspace uploaded itself; replace it with a current ffmpeg on servers if that matters to you.
- `npm audit` reports the image library `sharp`, which the voice model's toolkit (`@huggingface/transformers`) installs for image handling. No fixed version exists yet. AI Theatre never passes images to it, so the affected code is not reached; update `kokoro-js` when a fixed release appears.

## Storage and export

Lessons are JSON files in `data/workspaces/<workspace>/projects/`, and uploaded sounds are in `data/workspaces/<workspace>/assets/<project>/`. Recorded narration is in `data/speech/` (about 2.5 MB per minute), shared by all projects, and the voice model is in `data/models/`. Lessons point at their recordings there, so keep it with `data/projects/`.

- **Export** (sidebar): the whole project as JSON, which **Import** loads back.
- **Export animation**: the Theatre.js state, which loads directly with `getProject(id, { state })`.
- **Export frame**: the current frame as an `.svg` file.

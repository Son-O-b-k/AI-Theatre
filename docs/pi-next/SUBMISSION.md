# Pi Next submission kit: AI Theatre

Everything the submission form asks for, ready to paste or record. The final deadline is **Tuesday 5 January 2027, 11:59 PM PT**. The midpoint submission is optional.

## App name

**AI Theatre**

## Logo

`logo-512.png` (512 × 512) is the source file, and `logo.svg` holds the same image as a vector. It is our own chalkboard mark, with no Pi symbol or Pi name, as Pi's trademark guidelines require.

## Short description (one line)

> Ask a question and watch it explained: AI Theatre draws a short lesson on a board, step by step, with a natural voice.

## Description

> AI Theatre turns any question into a short animated lesson. Type what you want to understand, from compound interest to how a CPU runs code. AI Theatre plans the lesson in chapters, draws each one as clean diagrams on a board, and explains every step out loud with a natural voice.
>
> Every lesson stays editable. Rewrite a sentence and the animation re-times itself, ask for a new chapter, or change the voice. Lessons are kept in your library, can be shared as a link, and can be downloaded as a video with captions.
>
> Built for Pi:
> - **Sign in with Pi.** No email or password.
> - **Pay in Pi.** The Free plan gives 5 lessons a month. Creator (15 π a month) and Pro (39 π a month) add more lessons, sharing, video export, premium voices in 15 more languages, and your own brand. A payment adds a month or a year, and nothing renews by itself.
> - **Bring your own AI key.** Lessons written on your own OpenAI, Anthropic, Gemini, OpenRouter or Groq key don't use your plan's lessons.
>
> For teachers who need tomorrow's hardest topic explained visually, for creators making explainers without a studio, and for anyone who learns better by watching.

## Privacy policy

The policy is at `https://<your-domain>/privacy` (in the code, `src/landing/Privacy.tsx`). **Before submitting, replace the two placeholders at the top of that file**: your name or company, and a contact email address.

## Interface previews (screenshots)

Take these in Pi Browser on a phone held sideways, or in the sandbox, with a real lesson open:

1. **Home**: the question box with suggested questions.
2. **A lesson playing**: a board half drawn, with the caption visible.
3. **The chapter list**: a finished lesson with 4–5 chapters.
4. **Editing**: the editor open on a step, showing "Spotlights …" in plain words.
5. **Plans**: "Your plan" with the Pi prices (Creator 15 π, Pro 39 π).
6. **Your own key**: Workspace → AI models after "Connected. N models available."

## Demo video (3 minutes or less)

Record in the sandbox on Testnet so the payment is real but costs only Test Pi. The times below are targets; the whole video runs about 2:50.

| Time | On screen | Say |
|---|---|---|
| 0:00–0:15 | The landing page in Pi Browser | "Some topics are hard to explain in words. AI Theatre explains them the way a good teacher would: by drawing while it talks." |
| 0:15–0:30 | Tap **Start a lesson**, then **Sign in with Pi**, approve | "You sign in with Pi. There's no email and no password." |
| 0:30–1:15 | Ask "How does compound interest grow money?" The plan appears, and the first chapter draws itself | "One question is enough. It plans a lesson in chapters, then draws each one on the board and narrates every step." |
| 1:15–1:45 | Open the editor, change one sentence, and play the moment again | "Everything is editable. Change a sentence and the animation re-times itself." |
| 1:45–2:25 | Open **Upgrade**, choose Creator for a month, pay 15 Test Pi in the wallet, and see "Thank you! Creator is yours until …" | "Plans are paid in Pi at a fixed price. A payment adds a month or a year, and nothing renews behind your back." |
| 2:25–2:45 | Workspace → AI models: choose OpenAI, paste a key, Connect, and see the model list | "You can also bring your own AI key. Lessons on it don't use your plan." |
| 2:45–2:55 | The finished lesson playing | "AI Theatre: any question, drawn and explained. Built on Pi." |

Upload the video somewhere public (YouTube unlisted is fine) and paste the link into the form.

## Checklist before submitting

- [ ] Every team member has registered under the **Hackathon** tab in the Developer Web Console. Only one person submits the app.
- [ ] The app is registered in the Developer Portal (open `develop.pi` in Pi Browser), and its development URL is set.
- [ ] `PI_API_KEY` is set on the server. Keep `PI_SANDBOX=true` until Mainnet.
- [ ] Sign-in and a Test Pi payment work end to end in the sandbox.
- [ ] The privacy policy placeholders are filled in, and `/privacy` is reachable on the real domain.
- [ ] The app's domain does not start with "pi" (Pi's listing guidelines).
- [ ] The developer identity (KYC) is complete. Pi requires it for listing.
- [ ] The Pi prices in `shared/plans.ts` are final.
- [ ] Screenshots and the demo video are done; the video is 3 minutes or less.
- [ ] Confirm in writing with the organisers that a project started before the event qualifies. The hackathon page doesn't say.

## Hidden in this Pi version

These features don't fit a Pi app, so they are not shown:

- **Teams plan, team invitations and single sign-on.** They work by email, which Pi accounts don't have, and Teams is not sold in Pi.
- **SCORM export.** It is part of Teams.
- **Email and password sign-in.** Pi apps must sign in with Pi only. `EMAIL_LOGIN=true` turns it back on for testing.
- **Links to other sites for AI keys.** Pi's guidelines discourage sending people out of the app, so the form names the site instead.

// The viewer's own styles: it runs outside the app (embeds, SCORM), so it cannot rely on Tailwind.

export const VIEWER_CSS = `
.atv { font-family: 'Instrument Sans Variable', 'Inter Variable', system-ui, sans-serif; color: #f3f0e8; background: #1d2422; border-radius: 12px; overflow: hidden; }
.atv:fullscreen { display: flex; flex-direction: column; justify-content: center; border-radius: 0; }
.atv-frame { position: relative; aspect-ratio: 16 / 9; width: min(100%, 85vh * var(--atv-ratio, 1.78)); margin: 0 auto; container-type: inline-size; }
.atv:fullscreen .atv-frame { width: min(100%, (100vh - 52px) * var(--atv-ratio, 1.78)); margin: 0 auto; }
.atv-stage, .atv-stage svg { position: absolute; inset: 0; width: 100%; height: 100%; cursor: pointer; }
.atv-caption { position: absolute; left: 50%; bottom: 5%; transform: translateX(-50%); width: max-content; max-width: 84%; margin: 0;
  padding: 6px 14px; border-radius: 8px; background: rgba(0, 0, 0, 0.66); font-size: clamp(12px, 1.7cqw, 20px); line-height: 1.35;
  text-align: center; font-weight: 500; text-wrap: balance; pointer-events: none; }
.atv-big-play { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: 64px; height: 64px; border-radius: 50%;
  border: 1px solid rgba(255, 255, 255, 0.25); background: rgba(0, 0, 0, 0.45); color: #f3f0e8; cursor: pointer; display: grid; place-items: center; }
.atv-big-play svg { width: 28px; height: 28px; margin-left: 3px; }
.atv-big-play[hidden], .atv-caption[hidden] { display: none; }
.atv-empty { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; opacity: 0.7; }
.atv-bar { display: flex; align-items: center; gap: 4px; padding: 6px 8px; background: #151a19; flex-wrap: wrap; }
.atv-button { display: grid; place-items: center; width: 36px; height: 36px; border: 0; border-radius: 8px; background: transparent; color: #f3f0e8; cursor: pointer; }
.atv-button:hover:not(:disabled) { background: rgba(255, 255, 255, 0.1); }
.atv-button:disabled { opacity: 0.35; cursor: default; }
.atv-button.atv-off { opacity: 0.5; }
.atv-title { font-size: 13px; padding: 0 6px; max-width: 30%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.atv-time { font-size: 12px; opacity: 0.7; font-variant-numeric: tabular-nums; padding: 0 6px; }
.atv-track { flex: 1; min-width: 80px; height: 6px; border-radius: 3px; background: rgba(255, 255, 255, 0.15); cursor: pointer; position: relative; }
.atv-fill { height: 100%; width: 0; border-radius: 3px; background: #c8402a; }
.atv-quiz { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; padding: 16px; background: rgba(21, 26, 25, 0.92); }
/* While asking, the player grows to fit the question when the stage is shorter (a wide lesson on a phone). */
.atv-frame.atv-asking { aspect-ratio: auto !important; }
.atv-asking .atv-quiz { position: relative; inset: auto; min-height: 100%; }
.atv-quiz[hidden] { display: none; }
.atv-quiz-card { margin: auto 0; width: min(100%, 560px); display: flex; flex-direction: column; gap: 8px; font-size: clamp(13px, 2.2cqw, 17px); }
.atv-quiz-count { margin: 0; font-size: 0.75em; letter-spacing: 0.06em; text-transform: uppercase; opacity: 0.65; }
.atv-quiz-ask { margin: 0 0 4px; font-size: 1.15em; font-weight: 600; line-height: 1.3; }
.atv-quiz-choices { display: flex; flex-direction: column; gap: 6px; }
.atv-quiz-choice { text-align: left; padding: 9px 12px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.18); background: rgba(255, 255, 255, 0.06);
  color: inherit; font: inherit; cursor: pointer; }
.atv-quiz-choice:hover:not(:disabled) { background: rgba(255, 255, 255, 0.12); }
.atv-quiz-choice:disabled { cursor: default; opacity: 0.6; }
.atv-quiz-choice.atv-right { opacity: 1; border-color: #4ade80; background: rgba(74, 222, 128, 0.16); }
.atv-quiz-choice.atv-wrong { opacity: 1; border-color: #f87171; background: rgba(248, 113, 113, 0.16); }
.atv-quiz-after { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.atv-quiz-after[hidden] { display: none; }
.atv-quiz-verdict { flex-basis: 100%; margin: 2px 0; line-height: 1.4; }
.atv-quiz-next, .atv-quiz-again, .atv-quiz-skip { font: inherit; font-size: 0.9em; border-radius: 9px; padding: 7px 12px; cursor: pointer; }
.atv-quiz-next { border: 0; background: #c8402a; color: #fff; font-weight: 600; }
.atv-quiz-again { border: 1px solid rgba(255, 255, 255, 0.25); background: transparent; color: inherit; }
.atv-quiz-skip { align-self: flex-end; border: 0; background: transparent; color: inherit; opacity: 0.6; padding: 4px 6px; }
.atv-tick { position: absolute; top: -2px; width: 2px; height: 10px; margin-left: -1px; border-radius: 1px; background: rgba(255, 255, 255, 0.35); pointer-events: none; }
.atv-tick-on { background: rgba(255, 255, 255, 0.8); }
@media (max-width: 560px) {
  .atv-title { display: none; } .atv-track { order: -1; flex-basis: 100%; margin: 4px 4px 6px; }
  .atv-bar { gap: 2px; justify-content: space-between; } .atv-button { width: 32px; height: 36px; } .atv-time { display: none; }
}
@media (max-width: 400px) { .atv-full { display: none; } }
`

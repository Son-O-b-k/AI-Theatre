import type { ReactNode } from 'react'
import { Logo } from '../components/Logo'

// Fill these in before submitting; they appear on the page.
const OPERATOR = '[Your name or company]'
const CONTACT = '[privacy@your-domain]'
const UPDATED = '22 November 2026'

/**
 * The privacy policy, at /privacy. Keep it true to the code: if the app starts collecting or sending
 * anything new, say so here.
 */
export function Privacy() {
  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-4 py-6">
        <a href="/">
          <Logo />
        </a>
      </header>
      <main className="mx-auto max-w-3xl px-4 pb-20">
        <h1 className="font-serif text-4xl font-medium tracking-tight">Privacy policy</h1>
        <p className="mt-2 text-sm text-dim">Last updated {UPDATED}</p>

        <Section title="Who we are">
          AI Theatre turns a question into an animated, narrated lesson. It is run by {OPERATOR}. Questions about this policy or your data:{' '}
          <a className="text-accent underline" href={`mailto:${CONTACT}`}>
            {CONTACT}
          </a>
          .
        </Section>

        <Section title="What we collect">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>Your Pi account:</strong> your Pi user id and username, which Pi Network gives us when you sign in with Pi. We do not get your
              wallet, your email address or your password.
            </li>
            <li>
              <strong>Your lessons:</strong> what you ask for, and the lessons, narration and edits that result, so you can come back to them.
            </li>
            <li>
              <strong>Payments:</strong> for each Pi payment, its id, amount, the plan bought and the blockchain transaction id. Payments themselves
              are made in Pi Network; we never handle your wallet.
            </li>
            <li>
              <strong>Usage:</strong> how much AI each lesson used, to count your monthly lessons.
            </li>
            <li>
              <strong>Settings you give us:</strong> AI keys you add (stored encrypted, never shown again), and a brand logo and colours if you
              upload them.
            </li>
            <li>
              <strong>A sign-in cookie</strong> that keeps you signed in for up to 30 days. Your browser also remembers a few choices (voice,
              model, layout) on your own device.
            </li>
          </ul>
          <p className="mt-3">We do not use advertising or tracking tools, and we do not sell your data.</p>
        </Section>

        <Section title="Who else sees it">
          <ul className="list-disc space-y-2 pl-5">
            <li>
              <strong>The AI model that writes your lesson.</strong> Your request and lesson text are sent to it. That is the model we provide, or
              the AI service whose key you added (then that service's own terms apply).
            </li>
            <li>
              <strong>Premium voices</strong> (Pro), when you choose one: the narration text is sent to the speech service that reads it aloud. The
              standard voices run on our own server.
            </li>
            <li>
              <strong>Pi Network</strong>, which handles signing in and payments under its own privacy policy.
            </li>
            <li>
              <strong>Anyone you share a lesson with.</strong> A share link shows that lesson to whoever has the link, until you turn it off.
            </li>
          </ul>
        </Section>

        <Section title="How long we keep it">
          We keep your account and lessons while you use AI Theatre. Payment records are kept as long as the law requires. Signing out ends your
          session on that device.
        </Section>

        <Section title="Your choices">
          You can delete lessons and AI keys in the app at any time, and delete your whole account under Workspace → Account. That removes
          everything above except payment records, which are kept without anything that says who made them. To get a copy of your data, write to{' '}
          <a className="text-accent underline" href={`mailto:${CONTACT}`}>
            {CONTACT}
          </a>{' '}
          and we will do it within 30 days.
        </Section>

        <Section title="Children">AI Theatre is not meant for children under 13 without a parent or teacher's supervision.</Section>

        <Section title="Changes">If we change this policy, we will update the date above and tell you in the app when the change matters.</Section>
      </main>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="font-serif text-2xl font-medium">{title}</h2>
      <div className="mt-3 text-[15px] leading-relaxed text-dim [&_strong]:text-ink">{children}</div>
    </section>
  )
}

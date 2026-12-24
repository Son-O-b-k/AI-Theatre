// The plan catalog: the one place prices, allowances and features are defined.
// The landing page, the app and the server all read it, so they cannot disagree.

export type PlanId = 'free' | 'creator' | 'pro' | 'teams'
export type Interval = 'month' | 'year'

/** What a plan unlocks beyond its lessons and seats. The server checks these, not the marketing text. */
export type Feature = 'shareLinks' | 'videoExport' | 'premiumVoices' | 'branding' | 'ownProviders' | 'scorm' | 'sso'

export interface Plan {
  id: PlanId
  name: string
  blurb: string
  /** Price in US dollars per interval; null when sold by quote. */
  price: Record<Interval, number> | null
  /**
   * Fixed price in Pi for a month or a year, paid once through Pi payments (no renewals: Pi's
   * subscriptions are Testnet-only). Null when not sold for Pi.
   */
  piPrice: Record<Interval, number> | null
  /** Lessons included per calendar month (see LESSON_TOKENS), shared by the workspace. */
  lessons: number
  /**
   * Lessons per month written with the workspace's own AI key (null: no limit). The AI is paid for by
   * the key's owner, but narration, storage and rendering still cost us, so the cheaper plans cap it.
   */
  ownKeyLessons: number | null
  /** People who can work in the workspace; a Teams contract may set more. */
  seats: number
  allows: Feature[]
  /** Sold through self-serve checkout. */
  selfServe: boolean
  /** Shown on the pricing page. */
  features: string[]
}

/**
 * Usage is metered in AI tokens, the real cost driver, and shown as lessons. A typical five-chapter
 * lesson uses about 20,000 tokens, so editing or adding a chapter costs a fraction of a lesson.
 */
export const LESSON_TOKENS = 20_000

/** How lesson credits work, in the words the plan windows show. Keep it in step with NEEDS in server/lessons/jobs.ts. */
export const CREDITS_EXPLAINED =
  'Credits pay for what the AI writes, counted as it is used. A new lesson uses about 1 credit; adding or changing a chapter about ¼; writing questions with AI a small part of one. Editing yourself, copying chapters, watching, sharing and answering questions are free. Your plan\'s credits start again on the 1st; extra credits are kept until used.'

// The Pi edition sells lessons for Pi only, so no plan brings its own (separately paid) AI key.
const FREE: Feature[] = ['shareLinks']
const CREATOR: Feature[] = [...FREE, 'videoExport']
const PRO: Feature[] = [...CREATOR, 'premiumVoices', 'branding']
const TEAMS: Feature[] = [...PRO, 'scorm', 'sso']

export const PLANS: Record<PlanId, Plan> = {
  free: {
    id: 'free',
    name: 'Free',
    blurb: 'To see what it can do.',
    price: { month: 0, year: 0 },
    piPrice: null,
    lessons: 5,
    ownKeyLessons: 20,
    seats: 1,
    allows: FREE,
    selfServe: false,
    features: ['5 lesson credits a month', 'Natural recorded voices', 'Watch, edit and share links'],
  },
  creator: {
    id: 'creator',
    name: 'Creator',
    blurb: 'For teachers and creators.',
    price: { month: 15, year: 150 },
    piPrice: { month: 15, year: 150 },
    lessons: 30,
    ownKeyLessons: 150,
    seats: 1,
    allows: CREATOR,
    selfServe: true,
    features: ['30 lesson credits a month', 'Everything in Free', 'MP4 video export with captions'],
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    blurb: 'For people who publish every week.',
    price: { month: 39, year: 390 },
    piPrice: { month: 39, year: 390 },
    lessons: 100,
    ownKeyLessons: null,
    seats: 1,
    allows: PRO,
    selfServe: true,
    features: ['100 lesson credits a month', 'Everything in Creator', 'Premium voices and other languages', 'Your own brand colours and logo'],
  },
  teams: {
    id: 'teams',
    name: 'Teams',
    blurb: 'For schools and companies.',
    price: null,
    piPrice: null,
    lessons: 400,
    ownKeyLessons: null,
    seats: 5,
    allows: TEAMS,
    selfServe: false,
    features: [
      'Everything in Pro, shared by the team',
      'SCORM export for your LMS',
      'Single sign-on (Google, Microsoft, Okta)',
    ],
  },
}

/** Plans in ascending order; a move to a later plan is an upgrade. */
export const PLAN_ORDER: PlanId[] = ['free', 'creator', 'pro', 'teams']

export const isUpgrade = (from: PlanId, to: PlanId) => PLAN_ORDER.indexOf(to) > PLAN_ORDER.indexOf(from)

// The public lesson library: lessons their makers chose to publish, browsed by topic.

export const LIBRARY_TOPICS = {
  science: 'Science',
  math: 'Maths',
  technology: 'Technology',
  history: 'History',
  languages: 'Languages',
  money: 'Money and business',
  health: 'Health',
  arts: 'Arts',
  life: 'Life skills',
  other: 'Other',
} as const

export type LibraryTopic = keyof typeof LIBRARY_TOPICS
export const LIBRARY_TOPIC_IDS = Object.keys(LIBRARY_TOPICS) as LibraryTopic[]

/** Reports from this many different people hide a lesson until an admin looks at it. */
export const REPORTS_TO_HIDE = 3

/** A lesson in the library, as anyone browsing sees it. */
export interface LibraryLesson {
  /** The lesson's share link id: it opens at /s/<id>. */
  id: string
  title: string
  topic: LibraryTopic
  /** The name the maker chose to show. */
  author: string
  language: string
  format: 'landscape' | 'portrait' | 'square'
  chapters: number
  likes: number
  /** Only for someone signed in. */
  likedByMe: boolean
  publishedAt: string
}

export interface LibraryPage {
  total: number
  lessons: LibraryLesson[]
}

/** The maker's own view of a lesson's place in the library (null: not published). */
export interface LibraryListing {
  id: string
  topic: LibraryTopic
  author: string
  hidden: boolean
}

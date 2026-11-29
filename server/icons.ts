// The full Lucide icon set (about 2,000), for icons the AI names outside the app's own short list.
// The app ships only its own set; when the AI uses another icon, its shape is looked up here, on
// the server, and kept in the lesson, so viewers never download the whole set.

import { icons } from 'lucide'
import { lookUpIconsWith, type Glyph } from '../src/scene/schema'

const kebab = (pascal: string) =>
  pascal
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .replace(/([A-Z])([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()

const BY_NAME = new Map(Object.entries(icons).map(([name, node]) => [kebab(name), node as unknown as Glyph]))

/** Names models reach for that are not Lucide's own. */
const ALIASES: Record<string, string> = {
  ram: 'memory-stick',
  memory: 'memory-stick',
  'hard-disk': 'hard-drive',
  harddisk: 'hard-drive',
  hdd: 'hard-drive',
  ssd: 'hard-drive',
  storage: 'hard-drive',
  db: 'database',
  computer: 'monitor',
  pc: 'monitor',
  desktop: 'monitor',
  phone: 'smartphone',
  mobile: 'smartphone',
  email: 'mail',
  message: 'message-circle',
  chat: 'message-circle',
  money: 'banknote',
  cash: 'banknote',
  dollar: 'dollar-sign',
  person: 'user',
  people: 'users',
  team: 'users',
  gear: 'cog',
  internet: 'globe',
  web: 'globe',
  world: 'globe',
  security: 'shield',
  warning: 'triangle-alert',
  error: 'circle-x',
  success: 'circle-check',
  ok: 'circle-check',
  time: 'clock',
  speed: 'gauge',
  fast: 'zap',
  electricity: 'zap',
  idea: 'lightbulb',
  question: 'circle-help',
  search: 'search',
  router: 'router',
  network: 'network',
  api: 'webhook',
  queue: 'list-ordered',
  cache: 'layers',
  key: 'key-round',
  password: 'key-round',
  document: 'file-text',
  doc: 'file-text',
  photo: 'image',
  video: 'video',
  music: 'music',
  home: 'house',
  shop: 'store',
  car: 'car',
  plane: 'plane',
  ship: 'ship',
  train: 'train-front',
  food: 'utensils',
  water: 'droplet',
  fire: 'flame',
  temperature: 'thermometer',
  medicine: 'pill',
  doctor: 'stethoscope',
  school: 'school',
  student: 'graduation-cap',
  teacher: 'presentation',
}

/** Lucide's icon for a name a model wrote: exact, with its spaces, case, "-icon" or plural tidied, or a usual alias. */
export function lucideIcon(written: string): Glyph | undefined {
  const name = written
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/^lucide-/, '')
    .replace(/-icon$/, '')
  const singular = name.replace(/ies$/, 'y').replace(/(?<!s)s$/, '')
  for (const candidate of [name, ALIASES[name], singular, ALIASES[singular]]) {
    if (candidate && BY_NAME.has(candidate)) return BY_NAME.get(candidate)
  }
  return undefined
}

lookUpIconsWith(lucideIcon)

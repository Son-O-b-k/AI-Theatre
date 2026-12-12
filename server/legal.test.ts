import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, test } from 'node:test'
import type { Db } from './db'
import { deleteLegalDocument, Lang, legalDocument, legalOverview, saveLegalDocument, saveLegalSettings } from './legal'
import { legalRoutes } from './routes/legal'
import type { Deps } from './routes/context'
import { freshDb } from './test-db'

describe('privacy policy and terms', () => {
  let db: Db
  beforeEach(async () => (db = await freshDb()))
  afterEach(() => db.close())

  test('until an admin saves one, the English text shipped with the app is shown, with the settings filled in', async () => {
    const shipped = await legalDocument(db, 'privacy', 'fr')
    assert.deepEqual([shipped.lang, shipped.title, shipped.saved, shipped.languages], ['en', 'Privacy policy', false, ['en']])
    assert.match(shipped.body, /run by the team behind AI Theatre/, 'a sensible stand-in before the settings are made')
    assert.match(shipped.body, /Pi user id and username/, 'the Pi edition says what it really collects')

    await saveLegalSettings(db, { operator: 'Ada Lovelace Ltd', contact: 'privacy@example.com' })
    const filled = await legalDocument(db, 'terms')
    assert.match(filled.body, /run by Ada Lovelace Ltd/)
    assert.match(filled.body, /write to privacy@example\.com/)
    assert.doesNotMatch(filled.body, /\{\{/)
    assert.match((await legalDocument(db, 'terms', 'en', true)).body, /\{\{operator\}\}/, 'kept as placeholders for editing')
  })

  test('anyone can ask where to write for help: the contact address, or nothing before one is set', async () => {
    const app = legalRoutes({ db } as Deps)
    assert.deepEqual(await (await app.request('/contact')).json(), { email: '' })
    await saveLegalSettings(db, { operator: '', contact: 'help@example.com' })
    assert.deepEqual(await (await app.request('/contact')).json(), { email: 'help@example.com' })
  })

  test('a translation is shown in its language, and "pt-BR" falls back to "pt", then English', async () => {
    await saveLegalDocument(db, 'privacy', 'pt', { title: 'Política de privacidade', body: 'Gerido por {{operator}}.' }, 'ops@example.com')
    const pt = await legalDocument(db, 'privacy', 'pt-BR')
    assert.deepEqual([pt.lang, pt.title, pt.languages], ['pt', 'Política de privacidade', ['en', 'pt']])
    assert.equal((await legalDocument(db, 'privacy', 'de')).lang, 'en')
    assert.equal((await legalDocument(db, 'terms', 'pt')).lang, 'en', 'each document has its own translations')

    await saveLegalDocument(db, 'privacy', 'pt', { title: 'Privacidade', body: 'Novo.' }, 'ops@example.com')
    const raw = await legalDocument(db, 'privacy', 'pt', true)
    assert.deepEqual([raw.title, raw.updatedBy], ['Privacidade', 'ops@example.com'])

    assert.equal(await deleteLegalDocument(db, 'privacy', 'pt'), true)
    assert.equal(await deleteLegalDocument(db, 'privacy', 'pt'), false)
    assert.equal((await legalDocument(db, 'privacy', 'pt')).lang, 'en')
  })

  test('saving English replaces the shipped text; deleting it brings the shipped text back', async () => {
    await saveLegalDocument(db, 'terms', 'en', { title: 'Terms', body: 'Our own words.' }, 'ops@example.com')
    assert.equal((await legalDocument(db, 'terms')).body, 'Our own words.')
    const overview = await legalOverview(db)
    assert.deepEqual(overview.documents.find((d) => d.kind === 'terms')!.languages.map((l) => [l.lang, l.saved]), [['en', true]])
    await deleteLegalDocument(db, 'terms', 'en')
    assert.equal((await legalDocument(db, 'terms')).title, 'Terms of service')
  })

  test('language codes are checked and tidied', () => {
    assert.equal(Lang.parse('pt-br'), 'pt-BR')
    assert.equal(Lang.parse('fr'), 'fr')
    assert.throws(() => Lang.parse('../etc'))
    assert.throws(() => Lang.parse('english'))
  })
})

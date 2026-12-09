// Admin operations from the command line, for when the dashboard (ai-theatre-dashboard) is not at hand:
// invoiced plans (Teams is sold by quote and invoice, so it is switched on here).
//
//   npm run admin -- set-plan <owner email> teams --seats 10 --months 12 --name "Lagos Science School"
//   npm run admin -- end-plan <owner email>

import { existsSync } from 'node:fs'
import { PLANS, type PlanId } from '../../shared/plans'
import { userByEmail, workspacesOf } from '../accounts'
import { openDb, type Db } from '../db'
import { endManualPlan, setManualPlan } from './plans'

/** The workspace the person owns (their first one). */
async function ownedWorkspace(db: Db, email: string): Promise<string> {
  const user = await userByEmail(db, email)
  if (!user) throw new Error(`No account for ${email}`)
  const owned = (await workspacesOf(db, user.id)).find((w) => w.role === 'owner')
  if (!owned) throw new Error(`${email} owns no workspace`)
  return owned.id
}

async function main(args: string[]): Promise<void> {
  if (existsSync('.env')) process.loadEnvFile('.env')
  const [command, email, plan] = args
  const text = (name: string) => {
    const index = args.indexOf(`--${name}`)
    return index === -1 ? undefined : args[index + 1]
  }
  const option = (name: string) => (text(name) === undefined ? undefined : Number(text(name)))
  const db = await openDb()
  try {
    if (command === 'set-plan' && email && plan && plan in PLANS) {
      const months = option('months') ?? 12
      const until = new Date()
      until.setMonth(until.getMonth() + months)
      const workspaceId = await ownedWorkspace(db, email)
      await setManualPlan(db, workspaceId, plan as PlanId, option('seats') ?? null, until)
      const name = text('name')
      if (name) await db.run('UPDATE workspaces SET name = ? WHERE id = ?', name, workspaceId)
      console.log(`${email}: ${plan}${option('seats') ? `, ${option('seats')} seats` : ''}, until ${until.toDateString()}`)
    } else if (command === 'end-plan' && email) {
      await endManualPlan(db, await ownedWorkspace(db, email))
      console.log(`${email}: invoiced plan ended`)
    } else {
      console.log('Usage:\n  npm run admin -- set-plan <owner email> <plan> [--seats N] [--months N] [--name "Workspace name"]\n  npm run admin -- end-plan <owner email>')
      process.exitCode = 1
    }
  } finally {
    await db.close()
  }
}

if (import.meta.url === `file://${process.argv[1]}`) main(process.argv.slice(2))

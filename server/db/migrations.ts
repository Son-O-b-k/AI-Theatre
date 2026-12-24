// Append-only: each entry upgrades the schema by one version. Never edit a shipped migration.
// Written once for both databases; `sql` fills in the few places their syntax differs.
// Timestamps are ISO-8601 text in both, so they compare the same way everywhere.

import type { Dialect } from '.'

const SYNTAX = {
  sqlite: { autoId: 'INTEGER PRIMARY KEY AUTOINCREMENT' },
  postgres: { autoId: 'BIGSERIAL PRIMARY KEY' },
}

type Migration = (dialect: Dialect) => string

const sql =
  (build: (syntax: (typeof SYNTAX)['sqlite']) => string): Migration =>
  (dialect) =>
    build(SYNTAX[dialect])

export const MIGRATIONS: Migration[] = [
  sql(
    ({ autoId }) => `
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE workspaces (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE members (
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      role TEXT NOT NULL,
      PRIMARY KEY (workspace_id, user_id)
    );
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL
    );
    CREATE TABLE subscriptions (
      workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
      provider TEXT NOT NULL,
      provider_subscription_id TEXT NOT NULL,
      customer_id TEXT,
      plan TEXT NOT NULL,
      interval TEXT NOT NULL,
      status TEXT NOT NULL,
      current_period_end TEXT,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      previous_plan TEXT,
      previous_plan_until TEXT,
      discount_code TEXT,
      portal_url TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE (provider, provider_subscription_id)
    );
    CREATE TABLE checkouts (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      plan TEXT NOT NULL,
      interval TEXT NOT NULL,
      discount_code TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE billing_events (
      id TEXT PRIMARY KEY,
      provider TEXT NOT NULL,
      type TEXT NOT NULL,
      received_at TEXT NOT NULL
    );
    CREATE TABLE usage (
      id ${autoId},
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      kind TEXT NOT NULL,
      tokens INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX usage_by_workspace ON usage (workspace_id, created_at);`,
  ),
  // Email verification, password reset and teams.
  sql(
    () => `
    ALTER TABLE users ADD COLUMN email_verified_at TEXT;
    ALTER TABLE sessions ADD COLUMN workspace_id TEXT REFERENCES workspaces(id);
    ALTER TABLE subscriptions ADD COLUMN seats INTEGER;
    CREATE TABLE tokens (
      id TEXT PRIMARY KEY,
      kind TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL,
      used_at TEXT
    );
    CREATE TABLE invitations (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      email TEXT NOT NULL,
      role TEXT NOT NULL,
      invited_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      revoked_at TEXT
    );
    CREATE INDEX invitations_by_workspace ON invitations (workspace_id);`,
  ),
  // Lesson generation on the server: jobs, and the chapters they finish until the app collects them.
  sql(
    () => `
    CREATE TABLE jobs (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      project_id TEXT NOT NULL,
      mode TEXT NOT NULL,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT,
      created_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE TABLE job_outputs (
      id TEXT PRIMARY KEY,
      job_id TEXT NOT NULL REFERENCES jobs(id),
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      project_id TEXT NOT NULL,
      output TEXT NOT NULL,
      created_at TEXT NOT NULL,
      claimed_at TEXT
    );
    CREATE INDEX job_outputs_unclaimed ON job_outputs (workspace_id, project_id, claimed_at);`,
  ),
  // Sharing, branding, exports, a workspace's own AI providers, and single sign-on.
  sql(
    () => `
    ALTER TABLE workspaces ADD COLUMN brand TEXT;
    CREATE TABLE shares (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      project_id TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX shares_by_project ON shares (workspace_id, project_id);
    CREATE TABLE exports (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      project_id TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT,
      file TEXT,
      created_at TEXT NOT NULL,
      finished_at TEXT
    );
    CREATE TABLE workspace_providers (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      label TEXT NOT NULL,
      kind TEXT NOT NULL,
      base_url TEXT,
      api_key TEXT,
      models TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE sso_connections (
      workspace_id TEXT PRIMARY KEY REFERENCES workspaces(id),
      domain TEXT NOT NULL UNIQUE,
      issuer TEXT NOT NULL,
      client_id TEXT NOT NULL,
      client_secret TEXT NOT NULL,
      enforced INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE sso_logins (
      state TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      code_verifier TEXT NOT NULL,
      nonce TEXT NOT NULL,
      redirect_uri TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );`,
  ),
  // Pi Network: people sign in with Pi (their Pi user id, and username for display), and pay in Pi.
  sql(
    () => `
    ALTER TABLE users ADD COLUMN pi_uid TEXT;
    ALTER TABLE users ADD COLUMN pi_username TEXT;
    CREATE UNIQUE INDEX users_pi_uid ON users (pi_uid);
    CREATE TABLE pi_payments (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL REFERENCES workspaces(id),
      user_id TEXT NOT NULL REFERENCES users(id),
      plan TEXT NOT NULL,
      interval TEXT NOT NULL,
      amount TEXT NOT NULL,
      status TEXT NOT NULL,
      txid TEXT,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );`,
  ),
  // Jobs pick up where they left off after a restart: what was asked, the lesson's plan once made,
  // and how many times the job was resumed (a job that keeps stopping the server is not run again).
  sql(
    () => `
    ALTER TABLE jobs ADD COLUMN request TEXT;
    ALTER TABLE jobs ADD COLUMN outline TEXT;
    ALTER TABLE jobs ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;`,
  ),
  // Administration: accounts suspended by an admin, and a record of every admin action.
  sql(
    ({ autoId }) => `
    ALTER TABLE users ADD COLUMN suspended_at TEXT;
    ALTER TABLE users ADD COLUMN suspended_reason TEXT;
    CREATE TABLE admin_audit (
      id ${autoId},
      at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target TEXT,
      details TEXT,
      ip TEXT
    );
    CREATE INDEX admin_audit_at ON admin_audit (at);`,
  ),
  // Indexes for the lookups that run often or grow with the data: a user's workspaces (on every
  // signed-in request), signing a user out everywhere, a workspace's lessons and exports, the jobs
  // the server recovers and reports, a workspace's own AI keys, and the admin lists. IF NOT EXISTS
  // keeps this safe where an index was already added by hand.
  sql(
    () => `
    CREATE INDEX IF NOT EXISTS members_by_user ON members (user_id);
    CREATE INDEX IF NOT EXISTS sessions_by_user ON sessions (user_id);
    CREATE INDEX IF NOT EXISTS jobs_by_workspace ON jobs (workspace_id, created_at);
    CREATE INDEX IF NOT EXISTS jobs_by_status ON jobs (status, created_at);
    CREATE INDEX IF NOT EXISTS jobs_by_time ON jobs (created_at);
    CREATE INDEX IF NOT EXISTS job_outputs_by_job ON job_outputs (job_id);
    CREATE INDEX IF NOT EXISTS exports_by_project ON exports (workspace_id, project_id, kind, created_at);
    CREATE INDEX IF NOT EXISTS exports_by_status ON exports (status, created_at);
    CREATE INDEX IF NOT EXISTS exports_by_time ON exports (created_at);
    CREATE INDEX IF NOT EXISTS workspace_providers_by_workspace ON workspace_providers (workspace_id);
    CREATE INDEX IF NOT EXISTS users_by_created ON users (created_at);
    CREATE INDEX IF NOT EXISTS admin_audit_by_target ON admin_audit (target, id);`,
  ),
  // Reviews: one per user, stars and an optional comment, shown publicly only once an admin
  // publishes it. Editing a published review sends it back for moderation.
  sql(
    () => `
    CREATE TABLE reviews (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id),
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      comment TEXT NOT NULL DEFAULT '',
      author TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'published', 'hidden')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      moderated_at TEXT,
      moderated_by TEXT
    );
    CREATE INDEX reviews_by_status ON reviews (status, updated_at);`,
  ),
  // The privacy policy and terms, edited from the dashboard: one row per document and language (the
  // text shipped in content/legal is used until an admin saves one). Site settings hold what the
  // documents name in every language: who runs the site and how to reach them.
  sql(
    () => `
    CREATE TABLE legal_documents (
      kind TEXT NOT NULL CHECK (kind IN ('privacy', 'terms')),
      lang TEXT NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      updated_by TEXT,
      PRIMARY KEY (kind, lang)
    );
    CREATE TABLE site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );`,
  ),
  // Pi only: the memo Pi shows the payer for each payment, kept for the dashboard. Appended after
  // main's migrations; main's later ones go after this one in this edition.
  sql(() => `ALTER TABLE pi_payments ADD COLUMN memo TEXT;`),
  // The public lesson library: lessons published by their makers (each through its share link),
  // the likes they get, and reports from viewers; enough reports hide one until an admin decides.
  sql(
    () => `
    CREATE TABLE library_lessons (
      share_id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      topic TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL,
      format TEXT NOT NULL,
      chapters INTEGER NOT NULL,
      published_at TEXT NOT NULL,
      hidden_at TEXT,
      hidden_by TEXT
    );
    CREATE INDEX library_by_date ON library_lessons (hidden_at, published_at);
    CREATE INDEX library_by_project ON library_lessons (workspace_id, project_id);
    CREATE TABLE library_likes (
      share_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (share_id, user_id)
    );
    CREATE TABLE library_reports (
      share_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      PRIMARY KEY (share_id, user_id)
    );`,
  ),
  // Learners' answers to the questions at the end of chapters, so a teacher sees which one people
  // struggled with. A learner is a random id kept by their browser; only their first answer counts.
  sql(
    () => `
    CREATE TABLE quiz_answers (
      workspace_id TEXT NOT NULL,
      project_id TEXT NOT NULL,
      chapter_id TEXT NOT NULL,
      question_id TEXT NOT NULL,
      learner TEXT NOT NULL,
      choice INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      PRIMARY KEY (project_id, chapter_id, question_id, learner)
    );
    CREATE INDEX quiz_answers_by_workspace ON quiz_answers (workspace_id, project_id);`,
  ),
  // Extra lesson credits a workspace bought (or was given): kept until used, and spent only once the
  // month's credits are used up. Each grant is kept too, to show where a balance came from.
  sql(
    () => `
    CREATE TABLE credit_balances (
      workspace_id TEXT PRIMARY KEY,
      tokens INTEGER NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE credit_grants (
      id TEXT PRIMARY KEY,
      workspace_id TEXT NOT NULL,
      tokens INTEGER NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX credit_grants_by_workspace ON credit_grants (workspace_id, created_at);`,
  ),
  // Pi only: a payment buys a plan for a period, or a pack of lesson credits (shared/packs.ts), so
  // plan and interval may be empty and the pack is kept in its own column. SQLite can't relax NOT
  // NULL in place, so it copies the table; nothing refers to pi_payments.
  (dialect) =>
    dialect === 'postgres'
      ? `ALTER TABLE pi_payments ALTER COLUMN plan DROP NOT NULL, ALTER COLUMN interval DROP NOT NULL, ADD COLUMN pack TEXT;`
      : `CREATE TABLE pi_payments_next (
          id TEXT PRIMARY KEY,
          workspace_id TEXT NOT NULL REFERENCES workspaces(id),
          user_id TEXT NOT NULL REFERENCES users(id),
          plan TEXT,
          interval TEXT,
          amount TEXT NOT NULL,
          status TEXT NOT NULL,
          txid TEXT,
          created_at TEXT NOT NULL,
          completed_at TEXT,
          memo TEXT,
          pack TEXT
        );
        INSERT INTO pi_payments_next (id, workspace_id, user_id, plan, interval, amount, status, txid, created_at, completed_at, memo)
          SELECT id, workspace_id, user_id, plan, interval, amount, status, txid, created_at, completed_at, memo FROM pi_payments;
        DROP TABLE pi_payments;
        ALTER TABLE pi_payments_next RENAME TO pi_payments;`,
]

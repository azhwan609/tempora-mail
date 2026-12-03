import pg from "pg";
const { Pool } = pg;

if (!process.env.DATABASE_URL) {
  console.warn("[TEMPORA] DATABASE_URL is not configured. API will report not_ready.");
}

export const pool = process.env.DATABASE_URL
  ? new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL.includes("localhost") ? false : { rejectUnauthorized: false }, max: 10 })
  : null;

export async function initializeDatabase() {
  if (!pool) return false;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS mailboxes (
      id UUID PRIMARY KEY,
      address TEXT UNIQUE NOT NULL,
      token_hash TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('temporary','persistent')),
      expires_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS messages (
      id UUID PRIMARY KEY,
      mailbox_id UUID NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
      sender TEXT NOT NULL DEFAULT '',
      subject TEXT NOT NULL DEFAULT '(no subject)',
      text_body TEXT NOT NULL DEFAULT '',
      html_body TEXT NOT NULL DEFAULT '',
      received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      message_id TEXT,
      UNIQUE(mailbox_id, message_id)
    );
    CREATE INDEX IF NOT EXISTS messages_mailbox_received_idx ON messages(mailbox_id, received_at DESC);
    CREATE INDEX IF NOT EXISTS mailboxes_expiry_idx ON mailboxes(expires_at) WHERE expires_at IS NOT NULL;
  `);
  return true;
}

export async function cleanupExpiredMailboxes() {
  if (!pool) return;
  await pool.query("DELETE FROM mailboxes WHERE expires_at IS NOT NULL AND expires_at <= NOW()");
}
import Fastify from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import fastifyStatic from "@fastify/static";
import path from "node:path";
import { pool, initializeDatabase, cleanupExpiredMailboxes } from "./db.js";
import { uuid, newMailboxToken, hashToken, randomLocalPart, verifyMailgunSignature } from "./security.js";

const app = Fastify({ logger: true, bodyLimit: 2 * 1024 * 1024 });
await app.register(cors, { origin: process.env.APP_ORIGIN ? [process.env.APP_ORIGIN] : true });
await app.register(multipart, { attachFieldsToBody: true, limits: { fileSize: 1024 * 1024, files: 0, fields: 30 } });

const ready = await initializeDatabase().catch((error) => { app.log.error(error); return false; });
const domain = (process.env.MAIL_DOMAIN || "").trim().toLowerCase();
const clients = new Map();

function field(value) {
  if (value && typeof value === "object" && "value" in value) return value.value;
  return value ?? "";
}
function broadcast(mailboxId, event) {
  const listeners = clients.get(mailboxId);
  if (!listeners) return;
  for (const reply of listeners) reply.raw.write(`data: ${JSON.stringify(event)}\\n\\n`);
}
async function authorize(request, reply) {
  if (!pool) return reply.code(503).send({ error: "Database is not configured." });
  const token = request.headers["x-mailbox-token"] || request.query?.token;
  if (!token) return reply.code(401).send({ error: "Mailbox token required." });
  const result = await pool.query("SELECT id, address, kind, expires_at FROM mailboxes WHERE id=$1 AND token_hash=$2 AND (expires_at IS NULL OR expires_at > NOW())", [request.params.id, hashToken(token)]);
  if (!result.rowCount) return reply.code(401).send({ error: "Mailbox access denied or expired." });
  request.mailbox = result.rows[0];
}

app.get("/api/health", async () => ({
  status: ready && domain && process.env.MAILGUN_SIGNING_KEY ? "ready" : "not_ready",
  database: ready ? "connected" : "not_configured",
  inboundEmail: domain && process.env.MAILGUN_SIGNING_KEY ? "configured" : "not_configured",
  mailDomain: domain || null
}));

app.post("/api/mailboxes", async (request, reply) => {
  if (!pool) return reply.code(503).send({ error: "Database is not configured. Add DATABASE_URL to the server environment." });
  if (!domain || !/^[a-z0-9.-]+$/.test(domain)) return reply.code(503).send({ error: "Email receiving is not configured. Set MAIL_DOMAIN to a domain you control." });
  const { kind = "temporary", lifetime = "24h" } = request.body || {};
  if (!["temporary", "persistent"].includes(kind)) return reply.code(400).send({ error: "Invalid mailbox type." });
  const durations = { "10m": 10 * 60 * 1000, "1h": 60 * 60 * 1000, "24h": 24 * 60 * 60 * 1000, "7d": 7 * 24 * 60 * 60 * 1000 };
  if (kind === "temporary" && !durations[lifetime]) return reply.code(400).send({ error: "Choose a supported mailbox lifetime." });
  const id = uuid();
  const token = newMailboxToken();
  const address = `${randomLocalPart()}@${domain}`;
  const expiresAt = kind === "temporary" ? new Date(Date.now() + durations[lifetime]) : null;
  try {
    const result = await pool.query(
      "INSERT INTO mailboxes (id,address,token_hash,kind,expires_at) VALUES ($1,$2,$3,$4,$5) RETURNING id,address,kind,expires_at,created_at",
      [id, address, hashToken(token), kind, expiresAt]
    );
    return reply.code(201).send({ mailbox: result.rows[0], accessToken: token });
  } catch (error) {
    request.log.error(error);
    return reply.code(500).send({ error: "Could not create mailbox." });
  }
});

app.get("/api/mailboxes/:id", { preHandler: authorize }, async (request) => ({ mailbox: request.mailbox }));

app.get("/api/mailboxes/:id/messages", { preHandler: authorize }, async (request) => {
  const result = await pool.query(
    "SELECT id,sender,subject,text_body,received_at FROM messages WHERE mailbox_id=$1 ORDER BY received_at DESC LIMIT 100",
    [request.mailbox.id]
  );
  return { messages: result.rows };
});

app.get("/events/:id", { preHandler: authorize }, async (request, reply) => {
  reply.hijack();
  reply.raw.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" });
  reply.raw.write("event: connected\\ndata: {}\\n\\n");
  const set = clients.get(request.mailbox.id) || new Set();
  set.add(reply);
  clients.set(request.mailbox.id, set);
  request.raw.on("close", () => {
    set.delete(reply);
    if (!set.size) clients.delete(request.mailbox.id);
  });
});

app.post("/webhooks/mailgun", async (request, reply) => {
  if (!pool || !process.env.MAILGUN_SIGNING_KEY) return reply.code(503).send({ error: "Inbound email is not configured." });
  const body = request.body || {};
  const signature = { timestamp: field(body.timestamp), token: field(body.token), signature: field(body.signature) };
  if (!verifyMailgunSignature(signature, process.env.MAILGUN_SIGNING_KEY)) return reply.code(401).send({ error: "Invalid webhook signature." });
  const recipient = String(field(body.recipient)).toLowerCase();
  const sender = String(field(body.from)).slice(0, 320);
  const subject = String(field(body.subject) || "(no subject)").slice(0, 998);
  const textBody = String(field(body["stripped-text"]) || field(body["body-plain"]) || "").slice(0, 100000);
  const htmlBody = String(field(body["stripped-html"]) || field(body["body-html"]) || "").slice(0, 200000);
  const messageId = String(field(body["Message-Id"]) || field(body["message-id"]) || "").slice(0, 998) || null;
  const mailboxResult = await pool.query("SELECT id FROM mailboxes WHERE lower(address)=lower($1) AND (expires_at IS NULL OR expires_at > NOW())", [recipient]);
  if (!mailboxResult.rowCount) return reply.code(202).send({ accepted: false });
  const mailboxId = mailboxResult.rows[0].id;
  const inserted = await pool.query(
    "INSERT INTO messages (id,mailbox_id,sender,subject,text_body,html_body,message_id) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (mailbox_id,message_id) DO NOTHING RETURNING id,sender,subject,text_body,received_at",
    [uuid(), mailboxId, sender, subject, textBody, htmlBody, messageId]
  );
  if (inserted.rowCount) broadcast(mailboxId, { type: "message", message: inserted.rows[0] });
  return reply.code(200).send({ accepted: true });
});

app.delete("/api/mailboxes/:id", { preHandler: authorize }, async (request, reply) => {
  await pool.query("DELETE FROM mailboxes WHERE id=$1", [request.mailbox.id]);
  return reply.code(204).send();
});

app.setNotFoundHandler((request, reply) => reply.code(404).send({ error: "Route not found." }));
app.setErrorHandler((error, request, reply) => {
  request.log.error(error);
  reply.code(error.statusCode || 500).send({ error: error.statusCode ? error.message : "Internal server error." });
});

if (process.env.NODE_ENV === "production") {
  await app.register(fastifyStatic, { root: path.join(process.cwd(), "dist"), prefix: "/" });
  app.get("/", async (request, reply) => reply.sendFile("index.html"));
}

const port = Number(process.env.PORT || 3001);
await app.listen({ port, host: "0.0.0.0" });
if (pool) {
  const timer = setInterval(() => cleanupExpiredMailboxes().catch((error) => app.log.error(error)), 60_000);
  timer.unref();
}

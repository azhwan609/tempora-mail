import { useCallback, useEffect, useMemo, useState } from "react";

const API = "";
const timeLeft = (date) => {
  if (!date) return "No expiration";
  const ms = new Date(date).getTime() - Date.now();
  if (ms <= 0) return "Expired";
  const hours = Math.floor(ms / 3600000);
  const minutes = Math.floor((ms % 3600000) / 60000);
  return hours ? `${hours}h ${minutes}m remaining` : `${minutes}m remaining`;
};
const formatDate = (date) => new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(new Date(date));

export default function App() {
  const [health, setHealth] = useState(null);
  const [mailbox, setMailbox] = useState(() => {
    try { return JSON.parse(localStorage.getItem("tempora.mailbox") || "null"); } catch { return null; }
  });
  const [messages, setMessages] = useState([]);
  const [selected, setSelected] = useState(null);
  const [kind, setKind] = useState("temporary");
  const [lifetime, setLifetime] = useState("24h");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState(false);

  const request = useCallback(async (path, options = {}) => {
    const response = await fetch(API + path, {
      ...options,
      headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(mailbox?.accessToken ? { "x-mailbox-token": mailbox.accessToken } : {}), ...options.headers }
    });
    const data = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
    return data;
  }, [mailbox]);

  useEffect(() => { fetch("/api/health").then(r => r.json()).then(setHealth).catch(() => setHealth({ status: "offline" })); }, []);

  const refresh = useCallback(async () => {
    if (!mailbox) return;
    try {
      const data = await request(`/api/mailboxes/${mailbox.id}/messages`);
      setMessages(data.messages || []);
    } catch (error) { setNotice(error.message); }
  }, [mailbox, request]);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    if (!mailbox) return;
    const source = new EventSource(`/events/${mailbox.id}?token=${encodeURIComponent(mailbox.accessToken)}`);
    source.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.type === "message") setMessages(current => [payload.message, ...current]);
      } catch {}
    };
    source.onerror = () => {};
    return () => source.close();
  }, [mailbox]);

  const createMailbox = async () => {
    setBusy(true); setNotice("");
    try {
      const data = await request("/api/mailboxes", { method: "POST", body: JSON.stringify({ kind, lifetime }) });
      const saved = { ...data.mailbox, accessToken: data.accessToken };
      localStorage.setItem("tempora.mailbox", JSON.stringify(saved));
      setMailbox(saved); setMessages([]); setSelected(null);
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  };
  const copyAddress = async () => {
    if (!mailbox) return;
    await navigator.clipboard.writeText(mailbox.address);
    setCopied(true); setTimeout(() => setCopied(false), 1600);
  };
  const deleteMailbox = async () => {
    if (!mailbox || !confirm("Permanently delete this mailbox and its messages?")) return;
    try { await request(`/api/mailboxes/${mailbox.id}`, { method: "DELETE" }); }
    catch (error) { setNotice(error.message); return; }
    localStorage.removeItem("tempora.mailbox"); setMailbox(null); setMessages([]); setSelected(null);
  };

  const activeMessage = useMemo(() => messages.find(m => m.id === selected), [messages, selected]);

  return <main className="app-shell">
    <div className="ambient ambient-one" /><div className="ambient ambient-two" />
    <header className="topbar glass">
      <a className="brand" href="#"><span className="brand-mark">T</span><span>TEMPORA<small>PRIVATE MAIL</small></span></a>
      <div className="topbar-right"><span className={health?.status === "ready" ? "status-dot ready" : "status-dot"} /> <span className="status-label">{health?.status === "ready" ? "SYSTEM READY" : "SETUP REQUIRED"}</span><span className="top-divider" /><span className="avatar">TM</span></div>
    </header>

    <section className="hero">
      <div><p className="eyebrow">YOUR PRIVATE EMAIL SPACE</p><h1>Mail, without the noise.</h1><p className="hero-copy">Create a private inbox in seconds. Receive messages securely, on your terms.</p></div>
      <div className="hero-chip"><span className="chip-icon">✳</span><span>Private by design</span></div>
    </section>

    {notice && <div className="notice" role="alert"><span>{notice}</span><button onClick={() => setNotice("")}>Dismiss</button></div>}
    {health && health.status !== "ready" && <div className="setup-note"><span className="setup-icon">i</span><div><strong>Mail service needs configuration</strong><p>Connect PostgreSQL and configure your verified inbound email domain to activate real mailbox delivery. No demo messages are generated.</p></div></div>}

    <section className="workspace">
      <aside className="sidebar glass">
        <div className="section-label">WORKSPACE</div>
        <button className="nav-item active"><span className="nav-icon">▣</span> Inbox <span className="nav-count">{messages.length}</span></button>
        <div className="section-label mailbox-label">MAILBOX</div>
        {mailbox ? <div className="mailbox-card"><span className="mailbox-type">{mailbox.kind === "temporary" ? "TEMPORARY" : "PERSISTENT"}</span><strong>{mailbox.address}</strong><small>{timeLeft(mailbox.expires_at)}</small></div> : <p className="empty-sidebar">No mailbox created yet.</p>}
        <div className="sidebar-bottom"><span className="secure-icon">◈</span><span>Encrypted access token</span></div>
      </aside>

      <section className="content glass">
        <div className="content-head"><div><p className="eyebrow">MAILBOX OVERVIEW</p><h2>{mailbox ? "Your inbox" : "Create your inbox"}</h2></div>
          {mailbox && <button className="ghost-button" onClick={refresh}>↻ <span>Refresh</span></button>}
        </div>

        {!mailbox ? <div className="create-panel">
          <div className="create-icon">✉</div><h3>A fresh inbox, on demand.</h3><p>Choose how you want to use your mailbox.</p>
          <div className="choice-row">
            <button className={kind === "temporary" ? "choice selected" : "choice"} onClick={() => setKind("temporary")}><span className="choice-symbol">◷</span><strong>Temporary</strong><small>Auto-expiring inbox</small></button>
            <button className={kind === "persistent" ? "choice selected" : "choice"} onClick={() => setKind("persistent")}><span className="choice-symbol">∞</span><strong>Persistent</strong><small>Keep and reuse</small></button>
          </div>
          {kind === "temporary" && <label className="field-label">MAILBOX LIFETIME<select value={lifetime} onChange={e => setLifetime(e.target.value)}><option value="10m">10 minutes</option><option value="1h">1 hour</option><option value="24h">24 hours</option><option value="7d">7 days</option></select></label>}
          <button className="primary-button" disabled={busy || health?.status !== "ready"} onClick={createMailbox}>{busy ? "Creating…" : "Create private inbox"} <span>↗</span></button>
          <small className="privacy-hint">A private access key is generated for this mailbox. Save it by keeping this browser data.</small>
        </div> : <div className="inbox-area">
          <div className="address-bar"><div><span className="address-label">YOUR EMAIL ADDRESS</span><strong>{mailbox.address}</strong></div><button className="copy-button" onClick={copyAddress}>{copied ? "Copied ✓" : "Copy address"}</button></div>
          <div className="inbox-toolbar"><span>{messages.length} {messages.length === 1 ? "MESSAGE" : "MESSAGES"}</span><button className="text-button" onClick={deleteMailbox}>Delete mailbox</button></div>
          <div className="message-layout">
            <div className="message-list">{messages.length ? messages.map(message => <button key={message.id} className={selected === message.id ? "message-row chosen" : "message-row"} onClick={() => setSelected(message.id)}><span className="sender-avatar">{(message.sender || "?").trim().charAt(0).toUpperCase()}</span><span className="message-meta"><strong>{message.sender || "Unknown sender"}</strong><span>{message.subject}</span><small>{formatDate(message.received_at)}</small></span></button>) : <div className="empty-inbox"><span>✉</span><strong>Your inbox is clear</strong><p>Messages sent to this address will appear here.</p></div>}</div>
            <div className="message-preview">{activeMessage ? <><div className="preview-date">{formatDate(activeMessage.received_at)}</div><h3>{activeMessage.subject}</h3><p className="preview-from">From {activeMessage.sender}</p><div className="preview-body">{activeMessage.text_body || "This message has no plain-text content."}</div></> : <div className="preview-empty"><span>↖</span><p>Select a message to read it</p></div>}</div>
          </div>
        </div>}
      </section>
    </section>
    <footer><span>© {new Date().getFullYear()} TEMPORA</span><span>PRIVATE MAILBOX INFRASTRUCTURE</span><span>BUILT FOR CONTROL.</span></footer>
  </main>;
}
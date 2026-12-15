// Visible only in the loopback-only test configuration. Plain links and
// selectable codes let two browser profiles share a single local mailbox.
const escape = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
export function inbox(messages) {
  const entries = messages.map(({ email, subject, text, at }) => {
    const code = text.match(/^\d{6}\b/)?.[0];
    const link = text.match(/http:\/\/127\.0\.0\.1:\d+\/p\/[a-f0-9-]{36}/)?.[0];
    const time = new Date(at).toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
    return (
      "<article><header><b>" +
      escape(email) +
      "</b><time>" +
      time +
      "</time></header><p>" +
      escape(subject) +
      "</p>" +
      (code
        ? "<code>" + code + "</code>"
        : link
          ? '<a href="' +
            link +
            '">' +
            link +
            "</a><small>Open this link in a private window to join as a second person.</small>"
          : escape(text)) +
      "</article>"
    );
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Local test inbox · Objectify</title>
  <style>
    body{margin:0 auto;padding:7vh 18px;max-width:550px;color:#191a2a;background:#f6f7fb;font:14px/1.5 system-ui}
    h1{font-size:24px;letter-spacing:-.9px;margin:0}header{display:flex;align-items:center;justify-content:space-between;gap:12px}
    article{background:white;padding:20px;margin:14px 0;border:1px solid #e0e2ed;border-radius:14px;box-shadow:0 3px 10px #1d193509}
    time,small,p{color:#606478}time{flex:none;font-size:12px}b,a{overflow-wrap:anywhere}
    a,code{color:#5925d6}code{font-size:26px;font-weight:650;letter-spacing:4px;user-select:all;-webkit-user-select:all}
    article a{user-select:all}small{display:block;margin-top:10px}header a{padding:8px 13px;background:#ebe6ff;border-radius:8px;text-decoration:none;font-weight:600}
  </style>
  <header><h1>Local test inbox</h1><a href="/local-inbox">Refresh</a></header>
  <p>Objectify keeps test mail on this computer for ten minutes. No emails are sent. Select a code to copy it.</p>
  ${entries.join("") || "<article>Request a sign-in code in Objectify, then refresh this page.</article>"}
  </html>`;
}

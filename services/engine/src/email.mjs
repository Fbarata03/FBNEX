// Emails to customers about their sites, sent through Resend (https://resend.com/docs/api-reference).
// Without RESEND_API_KEY nothing is sent. A failed email is logged and never stops a deployment.
const DASHBOARD = 'https://fbnex.com/apps/dashboard/';
// Customers reach FBNEX through the Help page (answered by the assistant, then by an administrator), never by email.
export const HELP = `${DASHBOARD}#/support`;

export function createMailer({ apiKey, from = 'FBNEX <avisos@fbnex.com>', fetchImpl = fetch, log = console } = {}) {
  async function send({ to, subject, text, html }) {
    if (!apiKey || !to) return false;
    try {
      const response = await fetchImpl('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: [to], subject, text, html }),
      });
      if (!response.ok) { log.error(`[email] Resend refused the email: ${response.status}`); return false; }
      return true;
    } catch (error) {
      log.error(`[email] ${error.message}`);
      return false;
    }
  }
  return { enabled: Boolean(apiKey), send };
}

const escape = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** One short email in the FBNEX look: a title, a few lines and one orange button. */
function layout({ title, lines, button }) {
  const html = `<!doctype html><html lang="pt-PT"><body style="margin:0;background:#0b0c0f;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#f3f4f6">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#0b0c0f;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#15161b;border:1px solid #2a2c33;border-radius:16px;padding:32px">
<tr><td style="font-size:18px;font-weight:700;color:#ffffff;padding-bottom:20px">FBNEX</td></tr>
<tr><td style="font-size:22px;font-weight:700;color:#ffffff;padding-bottom:12px">${escape(title)}</td></tr>
${lines.map((l) => `<tr><td style="font-size:15px;line-height:1.6;color:#c9ccd3;padding-bottom:10px">${escape(l)}</td></tr>`).join('')}
<tr><td style="padding-top:14px"><a href="${escape(button.href)}" style="display:inline-block;background:#ff7a1a;color:#1a0c02;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:999px">${escape(button.label)}</a></td></tr>
<tr><td style="font-size:12px;color:#8b909c;padding-top:24px">Recebes este email porque tens um site na FBNEX. Não respondas a este email: para falar connosco, abre a <a href="${HELP}" style="color:#ffb27a">página Ajuda</a> no painel.</td></tr>
</table></td></tr></table></body></html>`;
  const text = `${title}\n\n${lines.join('\n')}\n\n${button.label}: ${button.href}\n\nPara falar connosco, abre a página Ajuda: ${HELP}\n\nFBNEX`;
  return { html, text };
}

const hello = (name) => (name ? `Olá ${name},` : 'Olá,');

/** "Your site is live": sent once, the first time a site goes live. */
export function siteLiveEmail({ name, site, url }) {
  return {
    subject: `O teu site ${site} está no ar ✅`,
    ...layout({
      title: 'O teu site está no ar',
      lines: [hello(name), `${site} já está publicado em ${url}.`, 'Sempre que publicares uma versão nova, a anterior só é substituída quando a nova já responde.'],
      button: { label: 'Abrir o meu site', href: url },
    }),
  };
}

/** "Publishing failed": what went wrong and where to see the logs; says whether the old version still runs. */
export function deployFailedEmail({ name, site, reason, deploymentId, stillLive }) {
  return {
    subject: `A publicação de ${site} falhou`,
    ...layout({
      title: 'A publicação falhou',
      lines: [
        hello(name),
        `A última publicação de ${site} não chegou ao fim.`,
        stillLive ? 'A versão anterior continua no ar: os teus visitantes não notaram nada.' : 'O site ainda não está no ar.',
        `Motivo: ${reason}`,
      ],
      button: { label: 'Ver o que aconteceu', href: `${DASHBOARD}#/logs/${deploymentId}` },
    }),
  };
}

// Outgoing email — SERVER ONLY (D39). Gmail SMTP via nodemailer: set SMTP_USER (the
// Gmail address) and SMTP_PASS (a 16-character Google App Password). SMTP_HOST /
// SMTP_PORT override the Gmail defaults for any other SMTP provider.

import nodemailer, { type Transporter } from "nodemailer";

let transporter: Transporter | null = null;

export function isMailConfigured(): boolean {
  return Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);
}

function transport(): Transporter {
  if (!transporter) {
    const port = Number(process.env.SMTP_PORT || 465);
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port,
      secure: port === 465,
      auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    });
  }
  return transporter;
}

/** Send one email. Throws if SMTP isn't configured or the send fails. */
export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  if (!isMailConfigured()) throw new Error("Email is not configured (SMTP_USER / SMTP_PASS).");
  const name = process.env.SMTP_FROM_NAME || "Neeraj Competitive Classes";
  await transport().sendMail({
    from: `"${name}" <${process.env.SMTP_USER}>`,
    to,
    subject,
    text,
  });
}

/** Best-effort send for notifications — never throws. */
export async function trySendMail(to: string | undefined | null, subject: string, text: string) {
  if (!to || !isMailConfigured()) return;
  try {
    await sendMail(to, subject, text);
  } catch (err) {
    console.error("Email send failed:", err instanceof Error ? err.message : err);
  }
}

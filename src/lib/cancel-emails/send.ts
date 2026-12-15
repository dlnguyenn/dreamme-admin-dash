/**
 * Cancel emails — the mailer. Plain text from Dan's own address with no
 * Reply-To, so an answer goes straight back to him, as the email promises.
 */
import nodemailer from "nodemailer";
import { makeToken } from "@/lib/trial-emails/core";
import { publicBase } from "@/lib/trial-emails/send";

const USER = process.env.SUPPORT_IMAP_USER ?? "dan@dreamme.life";
const PASS = process.env.DREAMME_SMTP_PASS ?? "";

/** Signed like the trial emails' links; the "cancel:" prefix keeps the two apart. */
export const unsubscribeToken = (sendId: string) => makeToken(`cancel:${sendId}`, "unsub");

export async function sendCancelEmail(to: string, email: { subject: string; text: string }, sendId: string): Promise<string> {
  const unsub = `${publicBase()}/api/cancel-emails/unsubscribe?t=${unsubscribeToken(sendId)}`;
  const info = await nodemailer
    .createTransport({ host: "smtp.gmail.com", port: 465, secure: true, auth: { user: USER, pass: PASS } })
    .sendMail({
      from: { name: "Dan", address: "dan@dreamme.life" },
      to,
      subject: email.subject,
      text: email.text,
      headers: { "List-Unsubscribe": `<${unsub}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
  return info.messageId;
}

import nodemailer from "nodemailer";
import { db } from "../db/index.js";
import { logger } from "../logger.js";

export async function sendMailJob(job) {
  const settings = db.prepare(`SELECT * FROM mail_settings WHERE id=1`).get();
  if (!settings.smtp_host) throw new Error("SMTP no configurado");

  const transporter = nodemailer.createTransport({
    host: settings.smtp_host,
    port: settings.smtp_port,
    secure: !!settings.secure,
    auth: {
      user: settings.smtp_user,
      pass: settings.smtp_pass,
    },
  });
  logger.info("[EMAIL:BATCH] Mail Config", { host: settings.smtp_host, port: settings.smtp_port });

  const html = job.html;

  logger.info("[EMAIL:BATCH] Mail", { jobId: job.id, email: job.email_to });

  await transporter.sendMail({
    from: settings.from_email,
    to: job.email_to,
    subject: job.subject,
    html,
  });
}

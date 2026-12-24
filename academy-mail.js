import nodemailer from 'nodemailer';

const mailbox = /^[^\s@,;<>"()]+@[^\s@,;<>"()]+\.[^\s@,;<>"()]+$/;

export function academyMailLink(path, properties, env = process.env) {
  const base = new URL(env.PAI_PUBLIC_BASE_URL || '');
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw Error('Academy email requires an HTTPS website origin');
  }
  const link = new URL(path, base);
  if (link.origin !== base.origin) throw Error('Invalid Academy email path');
  if (properties) link.hash = new URLSearchParams(properties).toString();
  return link;
}

export async function sendAcademyMail(to, subject, text, {env = process.env, createTransport = nodemailer.createTransport} = {}) {
  const {PAI_SMTP_HOST:host, PAI_SMTP_USER:user, PAI_SMTP_PASS:pass, PAI_MAIL_FROM:from,
    PAI_ACADEMY_REPLY_TO:replyTo} = env;
  const port = Number(env.PAI_SMTP_PORT || 587);
  if (!host || !user || !pass || !from || /[\r\n]/.test(from) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw Error('Academy email is not configured');
  }
  if (typeof to !== 'string' || to.length > 254 || !mailbox.test(to) || (replyTo && !mailbox.test(replyTo))) {
    throw Error('Invalid Academy email address');
  }
  const relay = createTransport({host,port,secure:port===465,requireTLS:port!==465,
    connectionTimeout:5000,greetingTimeout:5000,socketTimeout:10000,auth:{user,pass}});
  const result = await relay.sendMail({from,to:{address:to},subject,text,
    ...(replyTo ? {replyTo:{address:replyTo}} : {})});
  if (result.accepted?.length !== 1 || result.rejected?.length) throw Error('Academy email was not accepted');
}

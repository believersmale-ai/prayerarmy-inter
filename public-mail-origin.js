import {isIP} from 'node:net';

const official = new Set(['prayerarmyinternational.com','www.prayerarmyinternational.com']);

export function publicMailOrigin(env = process.env) {
  const base = new URL(env.PAI_PUBLIC_BASE_URL || '');
  if (base.protocol !== 'https:' || base.username || base.password || base.search || base.hash || base.pathname !== '/') {
    throw Error('Public email requires an HTTPS website origin');
  }
  const nonProduction = ['development','test','staging'].includes(env.NODE_ENV);
  const host = base.hostname.toLowerCase();
  if (!nonProduction && (!official.has(host) || base.port)) {
    throw Error('Production email requires the official HTTPS website origin');
  }
  const privateHost = isIP(host.replace(/^\[|\]$/g,'')) || !host.includes('.') ||
    /(?:^|\.)localhost\.?$|\.(?:local|internal|lan|home|test|invalid|example)\.?$/i.test(host);
  if (env.NODE_ENV !== 'test' && privateHost) {
    throw Error('Public email cannot use a local or nonpublic host');
  }
  return base;
}

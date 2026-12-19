import nodemailer from 'nodemailer';

const subject='Prayer Army Academy — Application received';
const text=[
  'Prayer Army Academy received your application.',
  'This is a receipt, not an admission decision. The Academy will contact you after review.',
  'If you did not submit an application, you can ignore this email.',
].join('\n\n');

function singleMailbox(input) {
  if (typeof input!=='string' || input.length>254 || input!==input.trim()) return false;
  const [local,domain,...extra]=input.split('@');
  return extra.length===0 && typeof domain==='string' && local.length<=64
    && /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/i.test(local)
    && /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i.test(domain);
}

export function academyReceiptSettings(env=process.env) {
  const port=Number(env.PAI_SMTP_PORT||587);
  if (env.PAI_ACADEMY_APPLICATION_RECEIPT_ENABLED!=='true'
    || env.PAI_ACADEMY_APPLICATION_RECEIPT_SMTP_VERIFIED!=='true'
    || !env.PAI_SMTP_HOST || !env.PAI_SMTP_USER || !env.PAI_SMTP_PASS
    || !singleMailbox(env.PAI_MAIL_FROM) || ![465,587].includes(port)) return null;
  return {
    from:env.PAI_MAIL_FROM,
    options:{
      host:env.PAI_SMTP_HOST, port, secure:port===465, requireTLS:port===587,
      tls:{minVersion:'TLSv1.2'}, connectionTimeout:5000, greetingTimeout:5000, socketTimeout:10000,
      auth:{user:env.PAI_SMTP_USER,pass:env.PAI_SMTP_PASS},
      disableFileAccess:true,disableUrlAccess:true,
    },
  };
}

export async function sendAcademyApplicationReceipt(to,{env=process.env,createTransport=nodemailer.createTransport}={}) {
  const settings=academyReceiptSettings(env);
  if (!settings || !singleMailbox(to)) return false;
  const transport=createTransport(settings.options);
  try {
    const result=await transport.sendMail({
      from:{name:'Prayer Army Academy',address:settings.from},
      to:{address:to},
      envelope:{from:settings.from,to:[to]},
      subject,text,
    });
    if (!result.accepted?.some(address=>address.toLowerCase()===to.toLowerCase()))
      throw new Error('Receipt not accepted by SMTP');
    return true;
  } finally {
    transport.close?.();
  }
}

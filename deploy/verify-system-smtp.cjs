async function verifySystemSmtp(email, testConnection) {
  if (String(email?.user || '').trim().toLowerCase() !== 'no-reply@zodo.ca') {
    throw new Error('SMTP_USER must be no-reply@zodo.ca for automated CRM mail.');
  }
  if (!email.host || !email.pass) {
    throw new Error('System SMTP host and password must be configured.');
  }

  const result = await testConnection({
    host: email.host,
    port: email.port || 587,
    user: email.user,
    pass: email.pass,
  });
  if (!result.ok) {
    throw new Error(`System SMTP authentication failed: ${result.error || 'unknown error'}`);
  }
}

module.exports = { verifySystemSmtp };

if (require.main === module) {
  const { config } = require('../backend/dist/backend/src/config/index.js');
  const { mailerService } = require('../backend/dist/backend/src/common/services/mailer.service.js');
  verifySystemSmtp(config.email, (smtp) => mailerService.testSmtpConnection(smtp))
    .then(() => console.log('System SMTP verified for no-reply@zodo.ca.'))
    .catch((error) => {
      console.error(`Deployment refused: ${error.message}`);
      process.exitCode = 1;
    });
}

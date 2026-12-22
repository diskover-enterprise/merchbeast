export function buildConfirmEmail(link: string): { subject: string; html: string } {
  return {
    subject: 'Confirm your email for Merch Beast',
    html: `<!DOCTYPE html>
<html>
<body style="margin:0;padding:32px 16px;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;">
  <div style="max-width:480px;margin:0 auto;background:#ffffff;border-radius:12px;padding:32px;">
    <h1 style="margin:0 0 16px;font-size:22px;color:#111827;">Confirm your email</h1>
    <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#374151;">
      Use the button below to finish creating your Merch Beast account. The link works for 1 hour.
    </p>
    <a href="${link}" style="display:inline-block;background:#f97316;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 24px;border-radius:10px;">Finish creating account</a>
    <p style="margin:24px 0 0;font-size:13px;line-height:1.6;color:#6b7280;">
      If you didn't ask for this, ignore this email and no account will be created.
    </p>
  </div>
</body>
</html>`,
  }
}

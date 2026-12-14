import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Resend } from 'resend';

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    };
    return entities[character]!;
  });
}

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);

  async sendEmailVerification(email: string, firstName: string, token: string) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    const frontendUrl = process.env.FRONTEND_URL;
    if (!apiKey || !from || !frontendUrl) {
      this.logger.error('Email verification configuration is incomplete.');
      throw new ServiceUnavailableException('Email delivery is not configured');
    }

    let verificationUrl: URL;
    try {
      const frontend = new URL(frontendUrl);
      if (
        (frontend.protocol !== 'https:' && frontend.protocol !== 'http:') ||
        frontend.username ||
        frontend.password ||
        (process.env.NODE_ENV === 'production' && frontend.protocol !== 'https:')
      ) {
        throw new Error('Invalid frontend URL');
      }
      verificationUrl = new URL('/verify-email', frontend);
      verificationUrl.searchParams.set('token', token);
    } catch {
      this.logger.error('Email verification configuration contains an invalid frontend URL.');
      throw new ServiceUnavailableException('Email delivery is not configured');
    }

    const safeName = escapeHtml(firstName || 'there');
    const safeUrl = escapeHtml(verificationUrl.toString());
    const resend = new Resend(apiKey);
    try {
      const { error } = await resend.emails.send({
        from,
        to: email,
        subject: 'Verify your UniDesk email address',
        html: `
          <!doctype html>
          <html lang="en">
            <body style="margin:0;background:#f6f7fb;font-family:Arial,sans-serif;color:#171a24">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px">
                <tr><td align="center">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e8e9ef;border-radius:16px">
                    <tr><td style="padding:32px">
                      <div style="font-size:22px;font-weight:700;color:#5b53d6">UniDesk</div>
                      <h1 style="font-size:22px;margin:28px 0 16px">Verify your email address</h1>
                      <p style="font-size:15px;line-height:1.6">Hello ${safeName},</p>
                      <p style="font-size:15px;line-height:1.6">Confirm this address to finish updating your UniDesk account email.</p>
                      <p style="margin:28px 0"><a href="${safeUrl}" style="display:inline-block;background:#5b53d6;color:#fff;text-decoration:none;padding:13px 20px;border-radius:8px;font-weight:600">Verify email</a></p>
                      <p style="font-size:13px;line-height:1.6;color:#555969">This secure link expires in 24 hours. If you did not request this change, you can ignore this email; your current email remains on your account.</p>
                    </td></tr>
                  </table>
                </td></tr>
              </table>
            </body>
          </html>
        `,
        text: `Hello ${firstName || 'there'},\n\nConfirm this address to finish updating your UniDesk account email: ${verificationUrl.toString()}\n\nThis secure link expires in 24 hours. If you did not request this change, you can ignore this email; your current email remains on your account.`,
      });
      if (error) {
        this.logger.error('Resend rejected an email verification message.');
        throw new ServiceUnavailableException('Email delivery failed');
      }
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error('Email verification delivery failed.');
      throw new ServiceUnavailableException('Email delivery failed');
    }
  }

  async sendPasswordResetEmail(email: string, firstName: string, token: string) {
    const apiKey = process.env.RESEND_API_KEY;
    const from = process.env.EMAIL_FROM;
    const frontendUrl = process.env.FRONTEND_URL;
    if (!apiKey || !from || !frontendUrl) {
      this.logger.error('Password reset email configuration is incomplete.');
      throw new ServiceUnavailableException('Email delivery is not configured');
    }

    let resetUrl: URL;
    try {
      const frontend = new URL(frontendUrl);
      if (
        (frontend.protocol !== 'https:' && frontend.protocol !== 'http:') ||
        frontend.username ||
        frontend.password ||
        (process.env.NODE_ENV === 'production' && frontend.protocol !== 'https:')
      ) {
        throw new Error('Invalid frontend URL');
      }
      resetUrl = new URL('/reset-password', frontend);
    } catch {
      this.logger.error('Password reset email configuration contains an invalid frontend URL.');
      throw new ServiceUnavailableException('Email delivery is not configured');
    }
    resetUrl.searchParams.set('token', token);

    const safeName = escapeHtml(firstName || 'there');
    const safeUrl = escapeHtml(resetUrl.toString());
    const resend = new Resend(apiKey);
    try {
      const { error } = await resend.emails.send({
        from,
        to: email,
        subject: 'Reset your UniDesk password',
        html: `
          <!doctype html>
          <html lang="en">
            <body style="margin:0;background:#f6f7fb;font-family:Arial,sans-serif;color:#171a24">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:32px 16px">
                <tr><td align="center">
                  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#fff;border:1px solid #e8e9ef;border-radius:16px">
                    <tr><td style="padding:32px">
                      <div style="font-size:22px;font-weight:700;color:#5b53d6">UniDesk</div>
                      <h1 style="font-size:22px;margin:28px 0 16px">Reset your password</h1>
                      <p style="font-size:15px;line-height:1.6">Hello ${safeName},</p>
                      <p style="font-size:15px;line-height:1.6">We received a request to reset the password for your UniDesk account. Use the button below to choose a new password.</p>
                      <p style="margin:28px 0">
                        <a href="${safeUrl}" style="display:inline-block;background:#5b53d6;color:#fff;text-decoration:none;padding:13px 20px;border-radius:8px;font-weight:600">Reset Password</a>
                      </p>
                      <p style="font-size:13px;line-height:1.6;color:#555969">This secure link expires in 15 minutes. If the button does not work, copy this link into your browser:</p>
                      <p style="font-size:12px;line-height:1.6;word-break:break-all"><a href="${safeUrl}" style="color:#5149c8">${safeUrl}</a></p>
                      <p style="font-size:13px;line-height:1.6;color:#777b8c">If you did not request a password reset, you can ignore this email. Your password will not change.</p>
                    </td></tr>
                  </table>
                </td></tr>
              </table>
            </body>
          </html>
        `,
        text: `Hello ${firstName || 'there'},\n\nWe received a request to reset your UniDesk password. Open this secure link to choose a new password: ${resetUrl.toString()}\n\nThe link expires in 15 minutes. If you did not request this, you can ignore this email.`,
      });
      if (error) {
        this.logger.error('Resend rejected a password reset email.');
        throw new ServiceUnavailableException('Email delivery failed');
      }
    } catch (error) {
      if (error instanceof ServiceUnavailableException) throw error;
      this.logger.error('Password reset email delivery failed.');
      throw new ServiceUnavailableException('Email delivery failed');
    }
  }
}

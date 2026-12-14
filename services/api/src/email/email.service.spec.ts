import { ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

const resendSend = vi.fn();
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: resendSend };
  },
}));

import { EmailService } from './email.service.js';

describe('EmailService', () => {
  const originalEnvironment = {
    apiKey: process.env.RESEND_API_KEY,
    from: process.env.EMAIL_FROM,
    frontendUrl: process.env.FRONTEND_URL,
  };
  const service = new EmailService();

  afterEach(() => {
    resendSend.mockReset();
    if (originalEnvironment.apiKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = originalEnvironment.apiKey;
    if (originalEnvironment.from === undefined) delete process.env.EMAIL_FROM;
    else process.env.EMAIL_FROM = originalEnvironment.from;
    if (originalEnvironment.frontendUrl === undefined) delete process.env.FRONTEND_URL;
    else process.env.FRONTEND_URL = originalEnvironment.frontendUrl;
  });

  it('sends a branded reset message using configured sender and URL', async () => {
    process.env.RESEND_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'UniDesk <onboarding@example.test>';
    process.env.FRONTEND_URL = 'https://unidesk.example.test';
    resendSend.mockResolvedValue({ data: { id: 'email-id' }, error: null });

    await service.sendPasswordResetEmail(
      'person@university.edu',
      '<Ada>',
      'raw-reset-token',
    );

    const message = resendSend.mock.calls[0]?.[0];
    expect(message.from).toBe('UniDesk <onboarding@example.test>');
    expect(message.to).toBe('person@university.edu');
    expect(message.subject).toBe('Reset your UniDesk password');
    expect(message.html).toContain('Hello &lt;Ada&gt;');
    expect(message.html).toContain(
      'https://unidesk.example.test/reset-password?token=raw-reset-token',
    );
    expect(message.html).toContain('expires in 15 minutes');
    expect(message.html).toContain('ignore this email');
  });

  it('throws when Resend rejects delivery', async () => {
    process.env.RESEND_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'UniDesk <onboarding@example.test>';
    process.env.FRONTEND_URL = 'https://unidesk.example.test';
    resendSend.mockResolvedValue({ data: null, error: { name: 'validation_error' } });

    await expect(
      service.sendPasswordResetEmail('person@university.edu', 'Ada', 'secret-token'),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('sends an email-verification message to the configured destination', async () => {
    process.env.RESEND_API_KEY = 'test-key';
    process.env.EMAIL_FROM = 'UniDesk <onboarding@example.test>';
    process.env.FRONTEND_URL = 'https://unidesk.example.test';
    resendSend.mockResolvedValue({ data: { id: 'email-id' }, error: null });

    await service.sendEmailVerification(
      'new@university.edu',
      '<Ada>',
      'raw-verification-token',
    );

    const message = resendSend.mock.calls[0]?.[0];
    expect(message.to).toBe('new@university.edu');
    expect(message.subject).toBe('Verify your UniDesk email address');
    expect(message.html).toContain('Hello &lt;Ada&gt;');
    expect(message.html).toContain(
      'https://unidesk.example.test/verify-email?token=raw-verification-token',
    );
    expect(message.html).toContain('expires in 24 hours');
  });
});

import { isRetryableSmtpError } from './smtp-email.provider';

describe('isRetryableSmtpError', () => {
  it('retries transient 4xx refusals', () => {
    expect(isRetryableSmtpError({ responseCode: 421 })).toBe(true);
    expect(isRetryableSmtpError({ responseCode: 450 })).toBe(true);
  });

  it('does not retry permanent 5xx rejections', () => {
    // 550 = no such mailbox. Redelivering wastes every remaining attempt.
    expect(isRetryableSmtpError({ responseCode: 550 })).toBe(false);
  });

  it('does not retry rejected credentials', () => {
    expect(isRetryableSmtpError({ code: 'EAUTH', responseCode: 535 })).toBe(false);
  });

  it('retries socket failures, which carry no response code', () => {
    expect(isRetryableSmtpError({ code: 'ECONNREFUSED' })).toBe(true);
    expect(isRetryableSmtpError(new Error('boom'))).toBe(true);
  });
});

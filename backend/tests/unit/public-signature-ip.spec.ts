import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';

jest.mock('../../src/modules/quotes/quotes.service', () => ({
  quotesService: { respondToQuote: jest.fn() },
}));
jest.mock('../../src/modules/proposals/proposals.service', () => ({
  proposalsService: { signProposal: jest.fn() },
}));

import { quotesController } from '../../src/modules/quotes/quotes.controller';
import { proposalsController } from '../../src/modules/proposals/proposals.controller';
import { quotesService } from '../../src/modules/quotes/quotes.service';
import { proposalsService } from '../../src/modules/proposals/proposals.service';

describe('public signature client IP', () => {
  const response = () => ({ json: jest.fn(), status: jest.fn().mockReturnThis() }) as any;
  const next = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    (quotesService.respondToQuote as jest.Mock).mockResolvedValue({ status: 'SIGNED' });
    (proposalsService.signProposal as jest.Mock).mockResolvedValue({ status: 'ACCEPTED' });
  });

  it('uses Express trusted req.ip rather than a forged quote X-Forwarded-For header', async () => {
    const req = {
      params: { token: 'quote-token' },
      body: { action: 'sign', signedByName: 'Customer' },
      headers: { 'x-forwarded-for': '203.0.113.10' },
      ip: '198.51.100.24',
      get: jest.fn(() => 'Test agent'),
    } as any;
    await quotesController.respondPublic(req, response(), next);
    expect(next).not.toHaveBeenCalled();
    expect(quotesService.respondToQuote).toHaveBeenCalledWith('quote-token', 'sign', expect.objectContaining({
      ipAddress: '198.51.100.24',
    }));
  });

  it('uses Express trusted req.ip rather than a forged proposal X-Forwarded-For header', async () => {
    const req = {
      params: { token: 'proposal-token' },
      body: { signedByName: 'Customer', signatureData: 'signature' },
      headers: { 'x-forwarded-for': '203.0.113.10' },
      ip: '198.51.100.24',
      socket: { remoteAddress: '127.0.0.1' },
    } as any;
    await proposalsController.signPublic(req, response(), next);
    expect(next).not.toHaveBeenCalled();
    expect(proposalsService.signProposal).toHaveBeenCalledWith('proposal-token', expect.objectContaining({
      ipAddress: '198.51.100.24',
    }));
  });

  it('uses the nearest untrusted address in the configured loopback proxy chain', async () => {
    const app = express();
    app.set('trust proxy', 'loopback');
    app.use(express.json());
    app.post('/quote/:token', (req, res, nextHandler) => {
      void quotesController.respondPublic(req, res, nextHandler);
    });
    app.post('/proposal/:token', (req, res, nextHandler) => {
      void proposalsController.signPublic(req, res, nextHandler);
    });

    const server: Server = await new Promise((resolve) => {
      const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
    });
    const port = (server.address() as AddressInfo).port;
    try {
      for (const path of ['/quote/quote-token', '/proposal/proposal-token']) {
        const result = await fetch(`http://127.0.0.1:${port}${path}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Forwarded-For': '203.0.113.10, 198.51.100.24',
          },
          body: JSON.stringify(path.startsWith('/quote')
            ? { action: 'sign', signedByName: 'Customer' }
            : { signedByName: 'Customer' }),
        });
        expect(result.status).toBe(200);
      }
      expect(quotesService.respondToQuote).toHaveBeenCalledWith('quote-token', 'sign', expect.objectContaining({
        ipAddress: '198.51.100.24',
      }));
      expect(proposalsService.signProposal).toHaveBeenCalledWith('proposal-token', expect.objectContaining({
        ipAddress: '198.51.100.24',
      }));
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });
});

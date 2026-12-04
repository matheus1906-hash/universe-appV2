import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  generateLicenseKeyPair,
  OfflineLicenseManager,
  signLicenseToken,
  verifyLicenseToken,
} from '@main/license';

describe('Offline Ed25519 License Key', () => {
  it('signs and verifies a valid token completely offline', () => {
    const { publicKeyPem, privateKeyPem } = generateLicenseKeyPair();
    const token = signLicenseToken(
      {
        v: 1,
        product: 'universe',
        holder: 'cliente@exemplo.com',
        issuedAt: '2026-12-03T12:00:00.000Z',
        orderId: 'KIW-991',
      },
      privateKeyPem,
    );

    const result = verifyLicenseToken(token, publicKeyPem);
    expect(result.valid).toBe(true);
    expect(result.payload?.holder).toBe('cliente@exemplo.com');
    expect(result.payload?.orderId).toBe('KIW-991');
  });

  it('rejects tampered payloads and wrong keys', () => {
    const pairA = generateLicenseKeyPair();
    const pairB = generateLicenseKeyPair();
    const token = signLicenseToken(
      {
        v: 1,
        product: 'universe',
        holder: 'a@b.com',
        issuedAt: new Date().toISOString(),
      },
      pairA.privateKeyPem,
    );

    // Wrong public key
    expect(verifyLicenseToken(token, pairB.publicKeyPem).valid).toBe(false);

    // Tampered payload
    const [prefix, , sig] = token.split('.');
    const fakePayload = Buffer.from(
      JSON.stringify({ v: 1, product: 'universe', holder: 'hacker@evil.com', issuedAt: '2026-01-01' }),
    ).toString('base64url');
    expect(verifyLicenseToken(`${prefix}.${fakePayload}.${sig}`, pairA.publicKeyPem).valid).toBe(
      false,
    );
  });

  it('allows free mode when enforcement is disabled and activates offline when enabled', async () => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'univ-lic-'));
    try {
      const freeMgr = new OfflineLicenseManager({ dataDir: tmp, enforcementEnabled: false });
      expect((await freeMgr.getStatus()).valid).toBe(true);

      const { publicKeyPem, privateKeyPem } = generateLicenseKeyPair();
      const enforcedMgr = new OfflineLicenseManager({
        dataDir: tmp,
        enforcementEnabled: true,
        publicKeyPem,
      });

      expect((await enforcedMgr.getStatus()).valid).toBe(false);

      const token = signLicenseToken(
        {
          v: 1,
          product: 'universe',
          holder: 'comprador@kiwify.com',
          issuedAt: new Date().toISOString(),
        },
        privateKeyPem,
      );

      const activated = await enforcedMgr.activate(token);
      expect(activated.valid).toBe(true);
      expect(activated.holder).toBe('comprador@kiwify.com');
      expect((await enforcedMgr.getStatus()).valid).toBe(true);
    } finally {
      await fs.rm(tmp, { recursive: true, force: true });
    }
  });
});

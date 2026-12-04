import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { LicenseStatus } from '@shared/types';

export interface LicensePayload {
  v: 1;
  product: 'universe';
  holder: string;
  issuedAt: string;
  orderId?: string;
}

export interface LicenseKeyPair {
  publicKeyPem: string;
  privateKeyPem: string;
}

const TOKEN_PREFIX = 'UNIV1';

/**
 * Generates an Ed25519 keypair for signing commercial one-time-purchase License Keys.
 */
export function generateLicenseKeyPair(): LicenseKeyPair {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

/**
 * Signs a LicensePayload offline into a compact, copy-pasteable token:
 * UNIV1.<base64url(payloadJson)>.<base64url(ed25519Signature)>
 */
export function signLicenseToken(payload: LicensePayload, privateKeyPem: string): string {
  const payloadBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  const signature = crypto.sign(null, payloadBytes, privateKeyPem);
  return `${TOKEN_PREFIX}.${payloadBytes.toString('base64url')}.${signature.toString('base64url')}`;
}

/**
 * Verifies a License Key strictly offline using the embedded Ed25519 public key.
 */
export function verifyLicenseToken(
  token: string,
  publicKeyPem: string,
): { valid: boolean; payload?: LicensePayload; reason?: string } {
  const cleaned = token.trim();
  const parts = cleaned.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) {
    return { valid: false, reason: 'Formato de chave inválido.' };
  }

  const [, payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) {
    return { valid: false, reason: 'Chave incompleta.' };
  }

  let payloadBytes: Buffer;
  let signatureBytes: Buffer;
  try {
    payloadBytes = Buffer.from(payloadB64, 'base64url');
    signatureBytes = Buffer.from(sigB64, 'base64url');
  } catch {
    return { valid: false, reason: 'Codificação da chave inválida.' };
  }

  let verified = false;
  try {
    verified = crypto.verify(null, payloadBytes, publicKeyPem, signatureBytes);
  } catch {
    return { valid: false, reason: 'Falha ao validar assinatura criptográfica.' };
  }

  if (!verified) {
    return { valid: false, reason: 'Assinatura da chave inválida ou adulterada.' };
  }

  try {
    const payload = JSON.parse(payloadBytes.toString('utf8')) as LicensePayload;
    if (payload.v !== 1 || payload.product !== 'universe' || !payload.holder) {
      return { valid: false, reason: 'Conteúdo da licença incompatível com o Universe.' };
    }
    return { valid: true, payload };
  } catch {
    return { valid: false, reason: 'Dados internos da licença corrompidos.' };
  }
}

export class OfflineLicenseManager {
  private readonly licenseFilePath: string;
  private readonly enforcementEnabled: boolean;
  private readonly publicKeyPem: string;

  constructor(options: {
    dataDir: string;
    enforcementEnabled?: boolean;
    publicKeyPem?: string;
  }) {
    this.licenseFilePath = path.join(options.dataDir, 'license.key');
    this.enforcementEnabled =
      options.enforcementEnabled ?? process.env.UNIVERSE_ENFORCE_LICENSE === '1';
    this.publicKeyPem = options.publicKeyPem ?? process.env.UNIVERSE_LICENSE_PUBLIC_KEY ?? '';
  }

  async getStatus(): Promise<LicenseStatus> {
    if (!this.enforcementEnabled) {
      return {
        enforcementEnabled: false,
        valid: true,
        holder: 'Modo livre (sem trava de licença)',
      };
    }

    if (!this.publicKeyPem) {
      return {
        enforcementEnabled: true,
        valid: false,
        reason: 'Chave pública não configurada neste build.',
      };
    }

    try {
      const token = await fs.readFile(this.licenseFilePath, 'utf8');
      const result = verifyLicenseToken(token, this.publicKeyPem);
      if (!result.valid || !result.payload) {
        return {
          enforcementEnabled: true,
          valid: false,
          reason: result.reason ?? 'Licença inválida.',
        };
      }
      return {
        enforcementEnabled: true,
        valid: true,
        holder: result.payload.holder,
        issuedAt: result.payload.issuedAt,
      };
    } catch {
      return {
        enforcementEnabled: true,
        valid: false,
        reason: 'Nenhuma chave de licença ativada neste computador.',
      };
    }
  }

  async activate(token: string): Promise<LicenseStatus> {
    if (!this.enforcementEnabled) {
      return this.getStatus();
    }
    const result = verifyLicenseToken(token, this.publicKeyPem);
    if (!result.valid || !result.payload) {
      return {
        enforcementEnabled: true,
        valid: false,
        reason: result.reason ?? 'Chave inválida.',
      };
    }
    await fs.mkdir(path.dirname(this.licenseFilePath), { recursive: true });
    await fs.writeFile(this.licenseFilePath, token.trim(), 'utf8');
    return {
      enforcementEnabled: true,
      valid: true,
      holder: result.payload.holder,
      issuedAt: result.payload.issuedAt,
    };
  }
}

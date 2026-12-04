#!/usr/bin/env node
/**
 * Offline Ed25519 License Key Generator for Universe (Kiwify / one-time purchase).
 *
 * Usage:
 *   node scripts/license-keygen.mjs init
 *   node scripts/license-keygen.mjs sign --private ./private.pem --holder "cliente@email.com" --order "KIW-123"
 *   node scripts/license-keygen.mjs verify --public ./public.pem --token "UNIV1...."
 */
import crypto from 'node:crypto';
import fs from 'node:fs';

const args = process.argv.slice(2);
const command = args[0];

function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 ? args[idx + 1] : undefined;
}

if (command === 'init') {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519', {
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  fs.writeFileSync('universe-license-public.pem', publicKey, 'utf8');
  fs.writeFileSync('universe-license-private.pem', privateKey, { encoding: 'utf8', mode: 0o600 });
  console.log('Par de chaves Ed25519 gerado:');
  console.log('  Pública (embutir no build): universe-license-public.pem');
  console.log('  Privada (MANTENHA EM SEGREDO): universe-license-private.pem');
} else if (command === 'sign') {
  const privatePath = getArg('--private');
  const holder = getArg('--holder');
  const orderId = getArg('--order');
  if (!privatePath || !holder) {
    console.error('Uso: node scripts/license-keygen.mjs sign --private <arquivo.pem> --holder <email/nome> [--order <id>]');
    process.exit(1);
  }
  const privateKeyPem = fs.readFileSync(privatePath, 'utf8');
  const payload = {
    v: 1,
    product: 'universe',
    holder,
    issuedAt: new Date().toISOString(),
    ...(orderId ? { orderId } : {}),
  };
  const payloadBytes = Buffer.from(JSON.stringify(payload), 'utf8');
  const signature = crypto.sign(null, payloadBytes, privateKeyPem);
  const token = `UNIV1.${payloadBytes.toString('base64url')}.${signature.toString('base64url')}`;
  console.log(token);
} else if (command === 'verify') {
  const publicPath = getArg('--public');
  const token = getArg('--token');
  if (!publicPath || !token) {
    console.error('Uso: node scripts/license-keygen.mjs verify --public <arquivo.pem> --token <UNIV1...>');
    process.exit(1);
  }
  const publicKeyPem = fs.readFileSync(publicPath, 'utf8');
  const parts = token.trim().split('.');
  if (parts.length !== 3 || parts[0] !== 'UNIV1') {
    console.error('INVALID: formato inválido');
    process.exit(1);
  }
  const payloadBytes = Buffer.from(parts[1], 'base64url');
  const sigBytes = Buffer.from(parts[2], 'base64url');
  const ok = crypto.verify(null, payloadBytes, publicKeyPem, sigBytes);
  if (!ok) {
    console.error('INVALID: assinatura inválida');
    process.exit(1);
  }
  console.log('VALID:', JSON.parse(payloadBytes.toString('utf8')));
} else {
  console.log('Comandos disponíveis: init | sign | verify');
}

'use strict';
// Archive ZIP minimale (sans dependance) : ecriture (stockage / deflate) et lecture (stockage / deflate).
// Suffisant pour l'import/export d'epreuves : pas de ZIP64 (< 4 Go, < 65 535 fichiers), pas de chiffrement.
const zlib = require('zlib');

const SIG_LOCAL = 0x04034b50, SIG_CENTRAL = 0x02014b50, SIG_END = 0x06054b50;

// entries : [{ name, data: Buffer, store?: boolean }] (store = true pour les medias deja compresses).
function createZip(entries) {
  const locals = [], centrals = [];
  let offset = 0;
  const now = new Date();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const dosDate = ((Math.max(1980, now.getFullYear()) - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const raw = Buffer.isBuffer(e.data) ? e.data : Buffer.from(e.data);
    const deflated = e.store ? null : zlib.deflateRawSync(raw);
    const useDeflate = deflated && deflated.length < raw.length;
    const body = useDeflate ? deflated : raw;
    const method = useDeflate ? 8 : 0;
    const crc = zlib.crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(SIG_LOCAL, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10); local.writeUInt16LE(dosDate, 12); local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18); local.writeUInt32LE(raw.length, 22); local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(SIG_CENTRAL, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10); central.writeUInt16LE(dosTime, 12); central.writeUInt16LE(dosDate, 14); central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20); central.writeUInt32LE(raw.length, 24); central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  if (offset > 0xfffffff0 || entries.length > 0xfffe) throw new Error('Archive trop volumineuse');
  const centralBuf = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(SIG_END, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, end]);
}

// Lit une archive : renvoie Map nom -> { size, read() } (read decompresse et verifie le CRC a la demande).
// Limites : nombre de fichiers et taille decompressee totale (contre les "bombes" zip).
function readZip(buf, limits) {
  const maxEntries = (limits && limits.maxEntries) || 5000;
  const maxTotal = (limits && limits.maxTotal) || 1024 * 1024 * 1024;
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 65535); i--) {
    if (buf.readUInt32LE(i) === SIG_END) { end = i; break; }
  }
  if (end < 0) throw new Error('Archive ZIP invalide');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  if (count > maxEntries) throw new Error('Trop de fichiers dans l\'archive');
  const files = new Map();
  let total = 0;
  for (let i = 0; i < count; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== SIG_CENTRAL) throw new Error('Archive ZIP corrompue');
    const flags = buf.readUInt16LE(p + 8), method = buf.readUInt16LE(p + 10), crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const lofs = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    p += 46 + nlen + elen + clen;
    if (name.endsWith('/')) continue;
    if (flags & 1) throw new Error('Archive chiffree non prise en charge');
    if (method !== 0 && method !== 8) throw new Error('Methode de compression non prise en charge');
    total += usize;
    if (total > maxTotal) throw new Error('Archive trop volumineuse une fois decompressee');
    files.set(name, {
      size: usize,
      read() {
        if (lofs + 30 > buf.length || buf.readUInt32LE(lofs) !== SIG_LOCAL) throw new Error('Archive ZIP corrompue');
        const start = lofs + 30 + buf.readUInt16LE(lofs + 26) + buf.readUInt16LE(lofs + 28);
        if (start + csize > buf.length) throw new Error('Archive ZIP tronquee');
        const body = buf.subarray(start, start + csize);
        const data = method === 0 ? Buffer.from(body) : zlib.inflateRawSync(body, { maxOutputLength: Math.max(1, usize) });
        if (data.length !== usize || zlib.crc32(data) !== crc) throw new Error('Fichier corrompu dans l\'archive : ' + name);
        return data;
      }
    });
  }
  return files;
}

module.exports = { createZip, readZip };

import crypto from 'node:crypto';
import fs from 'node:fs';
import { getRawHeader } from '@electron/asar';

const BLOCK_SIZE = 4 * 1024 * 1024; // 4MB, matching @electron/asar

interface AsarIntegrity {
  algorithm: string;
  hash: string;
  blockSize: number;
  blocks: string[];
}

interface AsarFileNode {
  size?: number;
  offset?: string;
  unpacked?: boolean;
  executable?: boolean;
  link?: string;
  integrity?: AsarIntegrity;
  files?: Record<string, AsarFileNode>;
}

type PayloadChunk =
  | { kind: 'slice'; srcOffset: number; length: number }
  | { kind: 'buffer'; buf: Buffer };

function align4(n: number): number {
  return (n + 3) & ~3;
}

function encodeAsarHeader(headerObj: AsarFileNode): { sizeBuf: Buffer; headerBuf: Buffer } {
  const strBuf = Buffer.from(JSON.stringify(headerObj), 'utf8');
  const alignedStrLen = align4(strBuf.length);
  const payloadSize = 4 + alignedStrLen;

  const headerBuf = Buffer.alloc(4 + payloadSize);
  headerBuf.writeUInt32LE(payloadSize, 0);
  headerBuf.writeUInt32LE(strBuf.length, 4);
  strBuf.copy(headerBuf, 8);

  const sizeBuf = Buffer.alloc(8);
  sizeBuf.writeUInt32LE(4, 0);
  sizeBuf.writeUInt32LE(headerBuf.length, 4);

  return { sizeBuf, headerBuf };
}

function computeIntegrity(buf: Buffer): AsarIntegrity {
  const fileHash = crypto.createHash('sha256').update(buf).digest('hex');
  const blocks: string[] = [];
  if (buf.length === 0) {
    blocks.push(crypto.createHash('sha256').update(Buffer.alloc(0)).digest('hex'));
  } else {
    for (let offset = 0; offset < buf.length; offset += BLOCK_SIZE) {
      const slice = buf.subarray(offset, Math.min(offset + BLOCK_SIZE, buf.length));
      blocks.push(crypto.createHash('sha256').update(slice).digest('hex'));
    }
  }
  return {
    algorithm: 'SHA256',
    hash: fileHash,
    blockSize: BLOCK_SIZE,
    blocks,
  };
}

export interface PatchAsarResult {
  patchedFiles: string[];
}

/**
 * Surgically patches matching packed files inside an ASAR archive without
 * extracting to disk or touching sibling `app.asar.unpacked` files.
 * Preserves all `unpacked`, `executable`, `link`, and `integrity` metadata.
 */
export function patchAsarInPlace(
  sourceAsarPath: string,
  destAsarPath: string,
  shouldPatch: (relPath: string) => boolean,
  transformContent: (relPath: string, original: Buffer) => Buffer,
): PatchAsarResult {
  const { header, headerSize } = getRawHeader(sourceAsarPath);
  const rootNode = header as AsarFileNode;
  const dataStart = 8 + headerSize;

  const chunks: PayloadChunk[] = [];
  const patchedFiles: string[] = [];
  let nextOffset = 0;

  const srcFd = fs.openSync(sourceAsarPath, 'r');
  try {
    const walk = (node: AsarFileNode, prefix: string) => {
      if (!node.files) return;
      for (const [name, child] of Object.entries(node.files)) {
        const relPath = prefix ? `${prefix}/${name}` : name;

        if (child.files) {
          walk(child, relPath);
          continue;
        }

        // Preserve unpacked files and symlinks verbatim without reading .unpacked
        if (child.unpacked || child.link !== undefined) {
          continue;
        }

        const size = child.size ?? 0;
        const origOffset = Number(child.offset ?? '0');

        if (shouldPatch(relPath)) {
          const origBuf = Buffer.alloc(size);
          if (size > 0) {
            fs.readSync(srcFd, origBuf, 0, size, dataStart + origOffset);
          }
          const nextBuf = transformContent(relPath, origBuf);
          const changed = !nextBuf.equals(origBuf);
          if (changed) {
            patchedFiles.push(relPath);
          }
          child.size = nextBuf.length;
          child.offset = String(nextOffset);
          if (child.integrity && changed) {
            child.integrity = computeIntegrity(nextBuf);
          }
          chunks.push({ kind: 'buffer', buf: nextBuf });
          nextOffset += nextBuf.length;
        } else {
          child.offset = String(nextOffset);
          if (size > 0) {
            chunks.push({ kind: 'slice', srcOffset: dataStart + origOffset, length: size });
          }
          nextOffset += size;
        }
      }
    };

    walk(rootNode, '');

    if (patchedFiles.length === 0) {
      return { patchedFiles };
    }

    const { sizeBuf, headerBuf } = encodeAsarHeader(rootNode);
    const dstFd = fs.openSync(destAsarPath, 'w');
    const copyBuf = Buffer.allocUnsafe(1024 * 1024); // 1MB copy buffer

    try {
      fs.writeSync(dstFd, sizeBuf);
      fs.writeSync(dstFd, headerBuf);

      for (const chunk of chunks) {
        if (chunk.kind === 'buffer') {
          if (chunk.buf.length > 0) {
            fs.writeSync(dstFd, chunk.buf);
          }
        } else {
          let remaining = chunk.length;
          let readPos = chunk.srcOffset;
          while (remaining > 0) {
            const toRead = Math.min(remaining, copyBuf.length);
            const bytesRead = fs.readSync(srcFd, copyBuf, 0, toRead, readPos);
            if (bytesRead <= 0) {
              throw new Error(`Unexpected EOF while copying ASAR payload at offset ${readPos}`);
            }
            fs.writeSync(dstFd, copyBuf, 0, bytesRead);
            readPos += bytesRead;
            remaining -= bytesRead;
          }
        }
      }
    } finally {
      fs.closeSync(dstFd);
    }
  } finally {
    fs.closeSync(srcFd);
  }

  return { patchedFiles };
}

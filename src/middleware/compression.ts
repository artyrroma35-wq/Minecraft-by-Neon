import zlib from 'node:zlib';
import type { NextFunction, Request, Response } from 'express';

export type SupportedEncoding = 'br' | 'gzip' | 'identity';

const MIN_COMPRESS_BYTES = 1024;

const COMPRESSIBLE_CONTENT_TYPE_RE =
  /^(?:text\/|application\/(?:javascript|x-javascript|json|xml|wasm|manifest\+json)|image\/svg\+xml)/i;

export function isCompressibleContentType(contentType: string | undefined): boolean {
  if (!contentType) return false;
  return COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType.trim());
}

/**
 * Selects the best supported compression encoding from an HTTP Accept-Encoding header.
 * Prefers Brotli (`br`) for ~15-20% smaller JS/CSS/JSON transfers, falling back to `gzip`.
 */
export function selectResponseEncoding(
  acceptEncodingHeader: string | string[] | undefined,
  contentType: string | undefined,
): SupportedEncoding {
  if (!isCompressibleContentType(contentType)) return 'identity';
  const raw = Array.isArray(acceptEncodingHeader)
    ? acceptEncodingHeader.join(',')
    : acceptEncodingHeader ?? '';
  if (!raw) return 'identity';

  let brQ = 0;
  let gzipQ = 0;
  for (const part of raw.split(',')) {
    const [encRaw, ...params] = part.trim().toLowerCase().split(';');
    if (encRaw !== 'br' && encRaw !== 'gzip') continue;
    let q = 1;
    for (const p of params) {
      const m = p.trim().match(/^q=([0-9.]+)$/);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed)) q = parsed;
      }
    }
    if (encRaw === 'br') brQ = Math.max(brQ, q);
    if (encRaw === 'gzip') gzipQ = Math.max(gzipQ, q);
  }

  if (brQ > 0 && brQ >= gzipQ) return 'br';
  if (gzipQ > 0) return 'gzip';
  if (brQ > 0) return 'br';
  return 'identity';
}

/**
 * Lightweight, zero-dependency Express compression middleware using Node's native `node:zlib`.
 * Compresses compressible payloads >= 1 KB with fast Brotli (quality 4) or Gzip (level 6),
 * cutting JS/CSS/JSON wire transfer sizes by ~70-80% in production.
 */
export function compressionMiddleware(req: Request, res: Response, next: NextFunction): void {
  if (req.method === 'HEAD' || req.headers['range']) {
    next();
    return;
  }

  const acceptEncoding = req.headers['accept-encoding'];
  if (!acceptEncoding) {
    next();
    return;
  }

  let decided = false;
  let compressor: zlib.BrotliCompress | zlib.Gzip | null = null;
  let buffered: Buffer[] = [];
  let bufferedBytes = 0;

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);

  const flushRaw = (finalChunk?: Buffer) => {
    if (buffered.length > 0) {
      for (const b of buffered) {
        origWrite(b);
      }
      buffered = [];
      bufferedBytes = 0;
    }
    if (finalChunk && finalChunk.length > 0) {
      origEnd(finalChunk);
    } else {
      origEnd();
    }
  };

  const initCompressor = (encoding: SupportedEncoding): boolean => {
    if (encoding === 'identity') return false;
    if (res.headersSent) return false;
    if (res.getHeader('Content-Encoding')) return false;
    if (res.statusCode < 200 || res.statusCode === 204 || res.statusCode === 304) return false;

    res.setHeader('Content-Encoding', encoding);
    res.vary('Accept-Encoding');
    res.removeHeader('Content-Length');

    compressor =
      encoding === 'br'
        ? zlib.createBrotliCompress({
            params: {
              [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
            },
          })
        : zlib.createGzip({ level: 6 });

    compressor.on('data', (chunk: Buffer) => {
      if (!res.writableEnded) {
        origWrite(chunk);
      }
    });
    compressor.on('drain', () => {
      if (!res.writableEnded) {
        res.emit('drain');
      }
    });
    compressor.on('end', () => {
      if (!res.writableEnded) {
        origEnd();
      }
    });
    compressor.on('error', () => {
      if (!res.writableEnded) {
        origEnd();
      }
    });
    res.on('close', () => {
      if (compressor && !compressor.destroyed) {
        compressor.destroy();
      }
    });
    return true;
  };

  const toBuffer = (chunk: unknown, encoding?: BufferEncoding): Buffer | null => {
    if (chunk === undefined || chunk === null) return null;
    if (Buffer.isBuffer(chunk)) return chunk;
    if (chunk instanceof Uint8Array) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    if (typeof chunk === 'string') return Buffer.from(chunk, encoding ?? 'utf8');
    return Buffer.from(String(chunk));
  };

  const decide = (totalBytes: number): boolean => {
    if (decided) return true;
    decided = true;
    const contentType = res.getHeader('Content-Type');
    const ctStr = Array.isArray(contentType) ? contentType[0] : contentType ? String(contentType) : undefined;
    const enc = totalBytes >= MIN_COMPRESS_BYTES ? selectResponseEncoding(acceptEncoding, ctStr) : 'identity';
    let ok = true;
    if (initCompressor(enc) && compressor) {
      for (const b of buffered) {
        ok = compressor.write(b);
      }
      buffered = [];
      bufferedBytes = 0;
    }
    return ok;
  };

  res.write = ((chunk: unknown, encodingOrCb?: BufferEncoding | ((err?: Error | null) => void), cb?: (err?: Error | null) => void) => {
    const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
    const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
    const buf = toBuffer(chunk, enc);

    if (!decided) {
      if (buf) {
        buffered.push(buf);
        bufferedBytes += buf.length;
      }
      const declaredLen = Number(res.getHeader('Content-Length'));
      if (bufferedBytes >= MIN_COMPRESS_BYTES || (Number.isFinite(declaredLen) && declaredLen >= MIN_COMPRESS_BYTES)) {
        const ok = decide(Math.max(bufferedBytes, Number.isFinite(declaredLen) ? declaredLen : 0));
        if (!compressor) {
          let rawOk = true;
          for (const b of buffered) rawOk = origWrite(b);
          buffered = [];
          bufferedBytes = 0;
          if (callback) callback(null);
          return rawOk;
        }
        if (callback) callback(null);
        return ok;
      }
      if (callback) callback(null);
      return true;
    }

    if (compressor) {
      if (buf) return compressor.write(buf, callback);
      if (callback) callback(null);
      return true;
    }
    return origWrite(chunk as never, encodingOrCb as never, cb as never);
  }) as typeof res.write;

  res.end = ((chunk?: unknown, encodingOrCb?: BufferEncoding | (() => void), cb?: () => void) => {
    const enc = typeof encodingOrCb === 'string' ? encodingOrCb : undefined;
    const callback = typeof encodingOrCb === 'function' ? encodingOrCb : cb;
    const buf = toBuffer(chunk, enc);

    if (!decided) {
      const total = bufferedBytes + (buf ? buf.length : 0);
      decide(total);
    }

    if (compressor) {
      if (callback) res.once('finish', callback);
      if (buf && buf.length > 0) {
        compressor.end(buf);
      } else {
        compressor.end();
      }
      return res;
    }

    if (callback) res.once('finish', callback);
    flushRaw(buf ?? undefined);
    return res;
  }) as typeof res.end;

  next();
}

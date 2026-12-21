const { AppError } = require('../utils/response');
const { MAX_CONTRACT_FILE_BYTES } = require('../utils/secureDocumentStorage');

const MAX_MESSAGE_FILES = 5;
const MAX_MESSAGE_MULTIPART_BYTES = MAX_CONTRACT_FILE_BYTES * 3; // Up to 30 MB aggregate multipart payload

/**
 * Parses optional or required multipart/form-data uploads for messaging endpoints
 * without external multer dependencies. When JSON content-type is used, delegates cleanly.
 */
const parseMessageMultipart = ({ required = false } = {}) => (req, res, next) => {
  if (Array.isArray(req.uploadedMessageFiles) && req.uploadedMessageFiles.length > 0) {
    return next();
  }

  const contentType = String(req.headers['content-type'] || '');
  const isMultipart = contentType.toLowerCase().includes('multipart/form-data');

  if (!isMultipart) {
    if (!required) {
      return next();
    }
    return next(
      new AppError(
        'Multipart file upload (multipart/form-data) is required for message attachments.',
        400,
        null,
        'MULTIPART_UPLOAD_REQUIRED'
      )
    );
  }

  const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  const boundary = boundaryMatch?.[1] || boundaryMatch?.[2];
  if (!boundary) {
    return next(new AppError('Malformed multipart/form-data header: missing boundary.', 400));
  }

  const chunks = [];
  let totalBytes = 0;
  let aborted = false;

  req.on('data', (chunk) => {
    if (aborted) return;
    totalBytes += chunk.length;
    if (totalBytes > MAX_MESSAGE_MULTIPART_BYTES) {
      aborted = true;
      req.pause();
      return next(
        new AppError(
          'Uploaded attachment payload exceeds the maximum allowed request size.',
          413,
          null,
          'FILE_TOO_LARGE'
        )
      );
    }
    chunks.push(chunk);
  });

  req.on('error', (err) => {
    if (!aborted) {
      aborted = true;
      next(new AppError(`Failed reading uploaded attachment stream: ${err.message}`, 400));
    }
  });

  req.on('end', () => {
    if (aborted) return;
    try {
      const rawBuffer = Buffer.concat(chunks);
      const boundaryBuf = Buffer.from(`--${boundary}`);
      const crlfCrlf = Buffer.from('\r\n\r\n');

      const fields = {};
      const files = [];

      let pos = rawBuffer.indexOf(boundaryBuf);
      while (pos !== -1) {
        let partStart = pos + boundaryBuf.length;

        if (rawBuffer.subarray(partStart, partStart + 2).toString('latin1') === '--') {
          break;
        }
        if (rawBuffer[partStart] === 0x0d && rawBuffer[partStart + 1] === 0x0a) {
          partStart += 2;
        } else if (rawBuffer[partStart] === 0x0a) {
          partStart += 1;
        }

        const headerEnd = rawBuffer.indexOf(crlfCrlf, partStart);
        if (headerEnd === -1) break;

        const nextBoundary = rawBuffer.indexOf(boundaryBuf, headerEnd + 4);
        if (nextBoundary === -1) break;

        const headerText = rawBuffer.subarray(partStart, headerEnd).toString('utf8');
        let bodyEnd = nextBoundary;
        if (rawBuffer[bodyEnd - 2] === 0x0d && rawBuffer[bodyEnd - 1] === 0x0a) {
          bodyEnd -= 2;
        } else if (rawBuffer[bodyEnd - 1] === 0x0a) {
          bodyEnd -= 1;
        }

        const partBody = rawBuffer.subarray(headerEnd + 4, bodyEnd);
        const nameMatch = headerText.match(/name="([^"]+)"/i);
        const filenameMatch = headerText.match(/filename="([^"]*)"/i);
        const partTypeMatch = headerText.match(/content-type:\s*([^\r\n;]+)/i);

        if (nameMatch) {
          const fieldName = nameMatch[1];
          if (filenameMatch) {
            if (partBody.length > 0) {
              if (files.length >= MAX_MESSAGE_FILES) {
                return next(
                  new AppError(
                    `You can attach up to ${MAX_MESSAGE_FILES} files per message.`,
                    400,
                    null,
                    'TOO_MANY_ATTACHMENTS'
                  )
                );
              }
              files.push({
                fieldName,
                originalName: filenameMatch[1] || 'attachment',
                mimeType: partTypeMatch ? partTypeMatch[1].trim() : 'application/octet-stream',
                buffer: Buffer.from(partBody),
                sizeBytes: partBody.length
              });
            }
          } else {
            fields[fieldName] = partBody.toString('utf8');
          }
        }

        pos = nextBoundary;
      }

      req.body = { ...(req.body || {}), ...fields };
      req.uploadedMessageFiles = files;

      if (required && files.length === 0) {
        return next(
          new AppError(
            'No file was attached. Select an image or document from your device.',
            400,
            null,
            'FILE_REQUIRED'
          )
        );
      }

      return next();
    } catch (err) {
      return next(new AppError(`Unable to parse uploaded attachments: ${err.message}`, 400));
    }
  });
};

module.exports = {
  parseMessageMultipart,
  MAX_MESSAGE_FILES,
  MAX_MESSAGE_MULTIPART_BYTES
};

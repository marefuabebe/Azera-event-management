const { AppError } = require('../utils/response');
const { MAX_CONTRACT_FILE_BYTES } = require('../utils/secureDocumentStorage');

const MAX_MULTIPART_REQUEST_BYTES = MAX_CONTRACT_FILE_BYTES + 256 * 1024; // 10 MB file + headers/fields

/**
 * Pure-Node hardened RFC 7578 multipart/form-data parser middleware for private document uploads.
 * Rejects arbitrary external URL JSON requests when file upload is required unless allowOptionalFile is enabled.
 */
const parseContractMultipart = ({ required = true } = {}) => (req, res, next) => {
  // Support direct mock injection in controller unit tests
  if (req.uploadedContractFile && Buffer.isBuffer(req.uploadedContractFile.buffer)) {
    return next();
  }

  const contentType = String(req.headers['content-type'] || '');
  const isMultipart = contentType.toLowerCase().includes('multipart/form-data');

  if (!isMultipart) {
    if (!required && req.body && typeof req.body === 'object') {
      return next();
    }
    return next(
      new AppError(
        'Multipart file upload (multipart/form-data) with a PDF, JPG, or PNG document from your device is required. External document URLs are strictly prohibited.',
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
    if (totalBytes > MAX_MULTIPART_REQUEST_BYTES) {
      aborted = true;
      req.pause();
      return next(
        new AppError(
          'Uploaded file exceeds the maximum allowed size of 10 MB.',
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
      next(new AppError(`Failed reading uploaded document stream: ${err.message}`, 400));
    }
  });

  req.on('end', () => {
    if (aborted) return;
    try {
      const rawBuffer = Buffer.concat(chunks);
      const boundaryBuf = Buffer.from(`--${boundary}`);
      const crlfCrlf = Buffer.from('\r\n\r\n');

      const fields = {};
      let uploadedFile = null;
      const uploadedFiles = {};

      let pos = rawBuffer.indexOf(boundaryBuf);
      while (pos !== -1) {
        let partStart = pos + boundaryBuf.length;

        // End boundary check ("--")
        if (rawBuffer.subarray(partStart, partStart + 2).toString('latin1') === '--') {
          break;
        }
        // Skip CRLF after boundary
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
              const fileObj = {
                fieldName,
                originalName: filenameMatch[1],
                mimeType: partTypeMatch ? partTypeMatch[1].trim() : 'application/octet-stream',
                buffer: Buffer.from(partBody),
                sizeBytes: partBody.length
              };
              // Preserve first file for backward compat
              if (!uploadedFile) {
                uploadedFile = fileObj;
              }
              // Also store by field name for endpoints that accept multiple files
              if (!uploadedFiles[fieldName]) {
                uploadedFiles[fieldName] = fileObj;
              }
            }
          } else {
            fields[fieldName] = partBody.toString('utf8');
          }
        }

        pos = nextBoundary;
      }

      req.body = { ...(req.body || {}), ...fields };
      // Expose per-field map for endpoints accepting multiple named files
      req.uploadedContractFiles = uploadedFiles;

      if (required && !uploadedFile) {
        return next(
          new AppError(
            'No document file was attached. Upload a signed PDF, JPG, or PNG file directly from your device.',
            400,
            null,
            'FILE_REQUIRED'
          )
        );
      }

      if (uploadedFile) {
        req.uploadedContractFile = uploadedFile;
      }

      return next();
    } catch (err) {
      return next(new AppError(`Unable to parse uploaded document: ${err.message}`, 400));
    }
  });
};

module.exports = {
  parseContractMultipart,
  MAX_MULTIPART_REQUEST_BYTES
};

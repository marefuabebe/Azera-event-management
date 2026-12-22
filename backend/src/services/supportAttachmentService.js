const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { AppError } = require('../utils/response');
const { getPrivateStorageRoot, sanitizeFilename } = require('../utils/secureDocumentStorage');

const MAX_SUPPORT_FILES = 3;
const MAX_SUPPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB per file

const FILE_RULES = {
  pdf: {
    extensions: ['.pdf'],
    mimes: ['application/pdf'],
    canonicalMime: 'application/pdf',
    validate: (buffer) => buffer.subarray(0, 5).toString('latin1') === '%PDF-'
  },
  png: {
    extensions: ['.png'],
    mimes: ['image/png'],
    canonicalMime: 'image/png',
    validate: (buffer) =>
      buffer.length >= 8 &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47 &&
      buffer[4] === 0x0d &&
      buffer[5] === 0x0a &&
      buffer[6] === 0x1a &&
      buffer[7] === 0x0a
  },
  jpg: {
    extensions: ['.jpg', '.jpeg'],
    mimes: ['image/jpeg', 'image/jpg', 'image/pjpeg'],
    canonicalMime: 'image/jpeg',
    validate: (buffer) =>
      buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  },
  webp: {
    extensions: ['.webp'],
    mimes: ['image/webp'],
    canonicalMime: 'image/webp',
    validate: (buffer) =>
      buffer.length >= 12 &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  },
  txt: {
    extensions: ['.txt'],
    mimes: ['text/plain'],
    canonicalMime: 'text/plain',
    validate: (buffer) => !buffer.includes(0)
  },
  csv: {
    extensions: ['.csv'],
    mimes: ['text/csv', 'application/vnd.ms-excel', 'text/plain'],
    canonicalMime: 'text/csv',
    validate: (buffer) => !buffer.includes(0)
  },
  docx: {
    extensions: ['.docx'],
    mimes: [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/zip',
      'application/octet-stream'
    ],
    canonicalMime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    validate: (buffer) => buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
  },
  xlsx: {
    extensions: ['.xlsx'],
    mimes: [
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/zip',
      'application/octet-stream'
    ],
    canonicalMime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    validate: (buffer) => buffer.length >= 4 && buffer[0] === 0x50 && buffer[1] === 0x4b
  }
};

const ALLOWED_EXTENSIONS = Object.values(FILE_RULES).flatMap((rule) => rule.extensions);

const assertSafeTicketId = (ticketId) => {
  const clean = String(ticketId || '').trim();
  if (!/^[a-zA-Z0-9_-]{4,120}$/.test(clean)) {
    throw new AppError('Invalid support ticket identifier for attachment storage.', 400);
  }
  return clean;
};

const validateSupportFile = (file) => {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new AppError('Uploaded attachment is empty.', 400, null, 'EMPTY_FILE');
  }
  if (file.buffer.length > MAX_SUPPORT_FILE_BYTES) {
    throw new AppError('Each attachment must be 5 MB or smaller.', 413, null, 'FILE_TOO_LARGE');
  }

  const originalName = sanitizeFilename(file.originalName || 'attachment').slice(0, 200);
  const ext = path.extname(originalName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.includes(ext)) {
    throw new AppError(
      `Unsupported attachment type '${ext || 'unknown'}'. Allowed: PDF, PNG, JPG, WEBP, TXT, CSV, DOCX, XLSX.`,
      400,
      null,
      'UNSUPPORTED_ATTACHMENT_TYPE'
    );
  }

  const typeKey = Object.keys(FILE_RULES).find((key) => FILE_RULES[key].extensions.includes(ext));
  const rule = FILE_RULES[typeKey];
  const declaredMime = String(file.mimeType || '').toLowerCase().split(';')[0].trim();

  if (declaredMime && declaredMime !== 'application/octet-stream' && !rule.mimes.includes(declaredMime)) {
    throw new AppError(
      `Attachment MIME type '${declaredMime}' does not match the '.${ext}' file type.`,
      400,
      null,
      'ATTACHMENT_MIME_MISMATCH'
    );
  }

  // Reject executable/script content regardless of extension.
  const head = file.buffer.subarray(0, 4).toString('latin1');
  if (head.startsWith('MZ') || head.startsWith('\x7fELF') || head.startsWith('#!')) {
    throw new AppError('Executable or script attachments are not allowed.', 400, null, 'UNSUPPORTED_ATTACHMENT_TYPE');
  }

  if (!rule.validate(file.buffer)) {
    throw new AppError(
      `Attachment content does not match the declared ${typeKey.toUpperCase()} file format.`,
      400,
      null,
      'INVALID_ATTACHMENT_CONTENT'
    );
  }

  return {
    typeKey,
    extension: ext,
    fileName: originalName,
    mimeType: rule.canonicalMime,
    sizeBytes: file.buffer.length
  };
};

const storeSupportFiles = async ({ ticketId, files, uploadedById }) => {
  if (!Array.isArray(files) || files.length === 0) return [];
  if (files.length > MAX_SUPPORT_FILES) {
    throw new AppError(
      `You can attach up to ${MAX_SUPPORT_FILES} files per request or reply.`,
      400,
      null,
      'TOO_MANY_ATTACHMENTS'
    );
  }

  const safeTicketId = assertSafeTicketId(ticketId);
  const rootDir = getPrivateStorageRoot();
  const ticketDir = path.resolve(rootDir, 'support', safeTicketId);

  if (!ticketDir.startsWith(rootDir + path.sep)) {
    throw new AppError('Unsafe support attachment storage path rejected.', 400);
  }

  // Validate all files before writing any of them to disk.
  const validated = files.map((file) => ({ file, meta: validateSupportFile(file) }));

  await fs.promises.mkdir(ticketDir, { recursive: true });

  const stored = [];
  try {
    for (const { file, meta } of validated) {
      const attachmentId = crypto.randomUUID();
      const fileKey = `support/${safeTicketId}/${attachmentId}${meta.extension}`;
      const absolutePath = path.resolve(rootDir, fileKey);
      if (!absolutePath.startsWith(ticketDir + path.sep)) {
        throw new AppError('Path traversal detected while storing support attachment.', 400);
      }
      await fs.promises.writeFile(absolutePath, file.buffer, { mode: 0o600 });
      stored.push({
        id: attachmentId,
        ticketId: safeTicketId,
        uploadedById,
        fileName: meta.fileName,
        fileKey,
        mimeType: meta.mimeType,
        sizeBytes: meta.sizeBytes
      });
    }
    return stored;
  } catch (error) {
    await cleanupSupportFiles(stored.map((item) => item.fileKey));
    throw error;
  }
};

const cleanupSupportFiles = async (fileKeys = []) => {
  const rootDir = getPrivateStorageRoot();
  await Promise.all(
    fileKeys.map(async (fileKey) => {
      try {
        const absolutePath = path.resolve(rootDir, fileKey);
        if (absolutePath.startsWith(rootDir + path.sep)) {
          await fs.promises.unlink(absolutePath);
        }
      } catch {
        // Best-effort cleanup only.
      }
    })
  );
};

const readSupportFile = async (fileKey) => {
  if (!fileKey || typeof fileKey !== 'string') {
    throw new AppError('Attachment file key is missing.', 404);
  }
  const cleanKey = fileKey.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!/^support\/[a-zA-Z0-9_-]{4,120}\/[a-zA-Z0-9-]{8,120}\.(pdf|png|jpg|jpeg|webp|txt|csv|docx|xlsx)$/i.test(cleanKey)) {
    throw new AppError('Invalid support attachment storage key.', 400);
  }
  const rootDir = getPrivateStorageRoot();
  const absolutePath = path.resolve(rootDir, cleanKey);
  if (!absolutePath.startsWith(rootDir + path.sep)) {
    throw new AppError('Unauthorized file path escape blocked.', 403);
  }
  try {
    return await fs.promises.readFile(absolutePath);
  } catch (err) {
    if (err.code === 'ENOENT') {
      throw new AppError('Support attachment could not be found in private storage.', 404);
    }
    throw err;
  }
};

module.exports = {
  MAX_SUPPORT_FILES,
  MAX_SUPPORT_FILE_BYTES,
  ALLOWED_EXTENSIONS,
  validateSupportFile,
  storeSupportFiles,
  cleanupSupportFiles,
  readSupportFile
};

'use strict';

const { randomUUID } = require('crypto');
const cloudinary = require('cloudinary').v2;
const { AppError } = require('../utils/response');
const logger = require('../utils/logger');

let configuredValues = '';

const getConfiguredClient = () => {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    throw new AppError(
      'Private image storage is not configured. Set Cloudinary credentials in the backend environment.',
      503,
      null,
      'CLOUDINARY_NOT_CONFIGURED'
    );
  }

  const fingerprint = `${cloudName}:${apiKey}:${apiSecret}`;
  if (fingerprint !== configuredValues) {
    cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
    configuredValues = fingerprint;
  }
  return { client: cloudinary, cloudName };
};

const uploadBuffer = (buffer, options) => new Promise((resolve, reject) => {
  const stream = options.client.uploader.upload_stream(options.uploadOptions, (error, result) => {
    if (error) reject(error);
    else resolve(result);
  });
  stream.end(buffer);
});

const uploadPrivateAsset = async (buffer, { assetType }) => {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new AppError('A non-empty image buffer is required for private storage.', 400, null, 'COMPANY_ASSET_REQUIRED');
  }
  if (!['signature', 'stamp'].includes(assetType)) {
    throw new AppError('Unsupported private company asset type.', 400, null, 'INVALID_COMPANY_ASSET_TYPE');
  }

  const { client } = getConfiguredClient();
  let result;
  try {
    result = await uploadBuffer(buffer, {
      client,
      uploadOptions: {
        folder: 'azra/company-signatures',
        public_id: `${assetType}-${randomUUID()}`,
        resource_type: 'image',
        type: 'authenticated',
        overwrite: false,
        unique_filename: false,
        use_filename: false
      }
    });
  } catch {
    throw new AppError(
      'Cloudinary could not store the private company image. No asset pair was saved.',
      502,
      null,
      'CLOUDINARY_UPLOAD_FAILED'
    );
  }

  if (!result?.asset_id || !result?.public_id || result.version == null || !result?.format) {
    throw new AppError(
      'Cloudinary returned incomplete private image metadata. No asset pair was saved.',
      502,
      null,
      'CLOUDINARY_METADATA_INCOMPLETE'
    );
  }

  return {
    assetId: result.asset_id,
    publicId: result.public_id,
    version: String(result.version),
    format: result.format
  };
};

const downloadPrivateAsset = async ({ publicId, format }) => {
  if (!publicId || !format) {
    throw new AppError('Private Cloudinary image metadata is incomplete.', 500, null, 'CLOUDINARY_METADATA_INCOMPLETE');
  }
  const { client } = getConfiguredClient();
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    let downloadUrl;
    try {
      downloadUrl = client.utils.private_download_url(publicId, format, {
        resource_type: 'image',
        type: 'authenticated',
        expires_at: Math.floor(Date.now() / 1000) + 60
      });
    } catch {
      throw new AppError('Cloudinary could not create a private image download.', 502, null, 'CLOUDINARY_DOWNLOAD_FAILED');
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 15000);
    try {
      const response = await fetch(downloadUrl, { signal: controller.signal });
      if (!response.ok) {
        if (attempt === 1 && (response.status === 429 || response.status >= 500)) continue;
        throw new AppError('Cloudinary could not retrieve the private company image.', 502, null, 'CLOUDINARY_DOWNLOAD_FAILED');
      }
      const contentLength = Number(response.headers.get('content-length') || 0);
      if (contentLength > 10 * 1024 * 1024) {
        throw new AppError('Private company image exceeds the allowed size.', 502, null, 'CLOUDINARY_ASSET_TOO_LARGE');
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length || buffer.length > 10 * 1024 * 1024) {
        throw new AppError('Cloudinary returned an empty or oversized company image.', 502, null, 'CLOUDINARY_ASSET_INVALID');
      }
      return buffer;
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.warn('[Cloudinary] Private image retrieval attempt failed.', {
        attempt,
        assetType: publicId.startsWith('azra/company-signatures/stamp-') ? 'stamp' : 'signature',
        errorName: error.name,
        errorCode: error.cause?.code || error.code || null
      });
      if (attempt === 2) {
        throw new AppError('Cloudinary private image retrieval failed or timed out after retry.', 502, null, 'CLOUDINARY_DOWNLOAD_FAILED');
      }
    } finally {
      clearTimeout(timeout);
    }
  }
};

const deletePrivateAsset = async (publicId) => {
  if (!publicId) return;
  const { client } = getConfiguredClient();
  const result = await client.uploader.destroy(publicId, {
    resource_type: 'image',
    type: 'authenticated',
    invalidate: true
  });
  if (!['ok', 'not found'].includes(result?.result)) {
    throw new AppError('Cloudinary did not confirm removal of an uncommitted image.', 502, null, 'CLOUDINARY_CLEANUP_FAILED');
  }
};

const uploadImage = async (file, options = {}) => {
  const buffer = Buffer.isBuffer(file)
    ? file
    : typeof file === 'string' && file.startsWith('data:')
      ? Buffer.from(file.slice(file.indexOf(',') + 1), 'base64')
      : null;
  if (!buffer?.length) {
    throw new AppError('A non-empty image buffer or base64 data URI is required.', 400, null, 'IMAGE_REQUIRED');
  }

  const { client } = getConfiguredClient();
  let result;
  try {
    result = await uploadBuffer(buffer, {
      client,
      uploadOptions: {
        folder: options.folder || 'azera',
        ...(options.publicId ? { public_id: options.publicId } : {}),
        resource_type: 'image',
        overwrite: false
      }
    });
  } catch {
    throw new AppError('Cloudinary image upload failed.', 502, null, 'CLOUDINARY_UPLOAD_FAILED');
  }
  return {
    publicId: result.public_id,
    secureUrl: result.secure_url,
    url: result.url,
    format: result.format,
    width: result.width,
    height: result.height,
    bytes: result.bytes
  };
};

module.exports = {
  uploadImage,
  uploadPrivateAsset,
  downloadPrivateAsset,
  deletePrivateAsset
};

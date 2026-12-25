import cloudinaryManifest from '../data/cloudinaryImages.json';

const CLOUD_NAME = import.meta.env.VITE_CLOUDINARY_CLOUD_NAME || 'onk8nec9';

/**
 * Resolves a local image filename or path to its Cloudinary CDN secure URL.
 * Falls back to the original path if not found in the manifest.
 *
 * @param {string} localPathOrFilename - e.g. '/images/hero-wedding.jpg' or 'hero-wedding.jpg'
 * @param {object} [transformations] - e.g. { width: 800, quality: 'auto', format: 'auto' }
 * @returns {string} Cloudinary secure URL or original path
 */
export function getCloudinaryUrl(localPathOrFilename, transformations = {}) {
  if (!localPathOrFilename) return '';

  // If already an external URL (e.g. Unsplash or Cloudinary), return as is
  if (localPathOrFilename.startsWith('http://') || localPathOrFilename.startsWith('https://')) {
    return localPathOrFilename;
  }

  // Extract basename (e.g. 'hero-wedding.jpg' from '/images/hero-wedding.jpg')
  const filename = localPathOrFilename.split('/').pop();
  const entry = cloudinaryManifest[filename];

  if (!entry || !entry.secureUrl) {
    return localPathOrFilename;
  }

  // If transformations requested, construct transformed URL
  if (Object.keys(transformations).length > 0) {
    const parts = [];
    if (transformations.format) parts.push(`f_${transformations.format}`);
    else parts.push('f_auto');

    if (transformations.quality) parts.push(`q_${transformations.quality}`);
    else parts.push('q_auto');

    if (transformations.width) parts.push(`w_${transformations.width}`);
    if (transformations.height) parts.push(`h_${transformations.height}`);
    if (transformations.crop) parts.push(`c_${transformations.crop}`);

    const transformStr = parts.join(',');
    return entry.secureUrl.replace('/upload/', `/upload/${transformStr}/`);
  }

  return entry.secureUrl;
}

export default {
  getCloudinaryUrl,
  manifest: cloudinaryManifest,
  cloudName: CLOUD_NAME
};

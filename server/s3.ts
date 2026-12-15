import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import crypto from 'crypto';
import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';

dotenv.config();

const MAX_POSTER_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_ATTACHMENT_BYTES = 15 * 1024 * 1024; // 15 MB

const POSTER_MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

const VOICE_MIME_TO_EXT: Record<string, string> = {
  'audio/webm': 'webm',
  'video/webm': 'webm',
  'audio/ogg': 'ogg',
  'audio/mp4': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/aac': 'aac',
};

const FILE_ALLOWED_MIMES = new Set<string>([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
  'image/webp',
  'video/mp4',
  'video/quicktime',
]);

function cleanEnvVal(val: string | undefined): string {
  if (!val) return '';
  let s = val.trim();
  if (
    (s.startsWith('"') && s.endsWith('"')) ||
    (s.startsWith("'") && s.endsWith("'"))
  ) {
    s = s.slice(1, -1).trim();
  }
  if (/^MY_[A-Z0-9_]+$/i.test(s)) return '';
  return s;
}

function resolveLocalS3Dir(): string {
  const preferred = path.resolve(process.cwd(), 'data', 's3-local');
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, {recursive: true});
    }
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'ihorse-s3-local');
    if (!fs.existsSync(fallback)) {
      fs.mkdirSync(fallback, {recursive: true});
    }
    return fallback;
  }
}

const LOCAL_S3_DIR = resolveLocalS3Dir();

export function normalizeMimeType(raw: string | undefined): string {
  if (!raw) return '';
  return raw.split(';')[0].trim().toLowerCase();
}

export function sanitizeUploadFileName(raw: string, fallback = 'file'): string {
  const base = path.basename(raw || fallback);
  const cleaned = base.replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '');
  return (cleaned || fallback).slice(0, 120);
}

export function isValidS3Key(key: string): boolean {
  if (!key || key.length > 300) return false;
  if (key.startsWith('/') || key.includes('..') || key.includes('\\')) {
    return false;
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(key)) return false;
  return key.startsWith('posters/') || key.startsWith('approvals/');
}

function verifyImageMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 12) return false;
  if (mimeType === 'image/jpeg' || mimeType === 'image/jpg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

class S3StorageService {
  private client: S3Client | null = null;
  private bucketName = 'movie-promotion';
  private region = 'ap-south-1';
  private mode: 'aws-s3' | 'local-s3-store' = 'local-s3-store';

  private configureFromEnv() {
    dotenv.config();
    this.bucketName =
      cleanEnvVal(process.env.S3_BUCKET_NAME) ||
      cleanEnvVal(process.env.APP_S3_BUCKET_NAME) ||
      'movie-promotion';

    this.region =
      cleanEnvVal(process.env.S3_REGION) ||
      cleanEnvVal(process.env.AWS_REGION) ||
      cleanEnvVal(process.env.APP_AWS_REGION) ||
      'ap-south-1';

    const accessKeyId =
      cleanEnvVal(process.env.AWS_ACCESS_KEY_ID) ||
      cleanEnvVal(process.env.APP_AWS_ACCESS_KEY_ID);
    const secretAccessKey =
      cleanEnvVal(process.env.AWS_SECRET_ACCESS_KEY) ||
      cleanEnvVal(process.env.APP_AWS_SECRET_ACCESS_KEY);
    const sessionToken =
      cleanEnvVal(process.env.AWS_SESSION_TOKEN) ||
      cleanEnvVal(process.env.APP_AWS_SESSION_TOKEN);

    const hasExplicitCreds = Boolean(accessKeyId && secretAccessKey);
    const isAwsComputeRuntime = Boolean(
      process.env.AWS_EXECUTION_ENV ||
        process.env.AWS_LAMBDA_FUNCTION_NAME ||
        process.env.AMPLIFY_COMPUTE ||
        process.env.USE_IAM_ROLE,
    );

    if (hasExplicitCreds || isAwsComputeRuntime) {
      this.mode = 'aws-s3';
      this.client = new S3Client({
        region: this.region,
        ...(hasExplicitCreds
          ? {
              credentials: {
                accessKeyId,
                secretAccessKey,
                ...(sessionToken ? {sessionToken} : {}),
              },
            }
          : {}),
      });
    } else {
      this.mode = 'local-s3-store';
      this.client = null;
    }
  }

  constructor() {
    this.configureFromEnv();
  }

  getInfo() {
    this.configureFromEnv();
    return {
      mode: this.mode,
      bucketName: this.bucketName,
      region: this.region,
    };
  }

  validatePosterUpload(buffer: Buffer, rawMimeType: string): {
    mimeType: string;
    ext: string;
  } {
    if (!buffer || buffer.length === 0) {
      throw new Error('Poster image file is empty.');
    }
    if (buffer.length > MAX_POSTER_BYTES) {
      throw new Error('Poster image must be 10 MB or smaller.');
    }
    const mimeType = normalizeMimeType(rawMimeType);
    const ext = POSTER_MIME_TO_EXT[mimeType];
    if (!ext) {
      throw new Error(
        'Unsupported poster format. Upload JPG, PNG, or WebP images only.',
      );
    }
    if (!verifyImageMagicBytes(buffer, mimeType)) {
      throw new Error(
        'Poster file contents do not match a valid JPG, PNG, or WebP image.',
      );
    }
    return {
      mimeType: mimeType === 'image/jpg' ? 'image/jpeg' : mimeType,
      ext,
    };
  }

  validateTaskAttachment(
    kind: 'file' | 'voice_note',
    buffer: Buffer,
    rawMimeType: string,
    rawFileName: string,
  ): {
    mimeType: string;
    safeFileName: string;
  } {
    if (!buffer || buffer.length === 0) {
      throw new Error('Uploaded file is empty.');
    }
    if (buffer.length > MAX_ATTACHMENT_BYTES) {
      throw new Error('Uploaded file exceeds the 15 MB limit.');
    }

    const mimeType = normalizeMimeType(rawMimeType);
    if (kind === 'voice_note') {
      const ext = VOICE_MIME_TO_EXT[mimeType];
      if (!ext) {
        throw new Error(
          'Unsupported voice note format. Allowed: WebM, OGG, MP4/M4A, MP3, WAV, AAC.',
        );
      }
      const normalizedMime = mimeType === 'video/webm' ? 'audio/webm' : mimeType;
      const safeFileName = sanitizeUploadFileName(
        rawFileName || `voice-note.${ext}`,
        `voice-note.${ext}`,
      );
      return {mimeType: normalizedMime, safeFileName};
    }

    if (!FILE_ALLOWED_MIMES.has(mimeType)) {
      throw new Error(
        'Unsupported file type. Allowed: PDF, Word, Excel, PowerPoint, TXT, CSV, JPG, PNG, WebP, MP4, MOV.',
      );
    }
    if (mimeType.startsWith('image/') && !verifyImageMagicBytes(buffer, mimeType)) {
      throw new Error('Uploaded image file signature is invalid.');
    }
    const safeFileName = sanitizeUploadFileName(rawFileName, 'review-file');
    return {mimeType, safeFileName};
  }

  async uploadObject(params: {
    key: string;
    body: Buffer;
    contentType: string;
    originalFileName?: string;
  }): Promise<{key: string; bucket: string; mode: 'aws-s3' | 'local-s3-store'}> {
    this.configureFromEnv();
    if (!isValidS3Key(params.key)) {
      throw new Error('Invalid S3 object key.');
    }

    if (this.mode === 'aws-s3' && this.client) {
      await this.client.send(
        new PutObjectCommand({
          Bucket: this.bucketName,
          Key: params.key,
          Body: params.body,
          ContentType: params.contentType,
          ...(params.originalFileName
            ? {
                Metadata: {
                  originalfilename: sanitizeUploadFileName(
                    params.originalFileName,
                  ),
                },
              }
            : {}),
        }),
      );
      return {
        key: params.key,
        bucket: this.bucketName,
        mode: 'aws-s3',
      };
    }

    const targetPath = path.resolve(LOCAL_S3_DIR, params.key);
    if (!targetPath.startsWith(LOCAL_S3_DIR + path.sep)) {
      throw new Error('Invalid local S3 path.');
    }
    fs.mkdirSync(path.dirname(targetPath), {recursive: true});
    fs.writeFileSync(targetPath, params.body);
    fs.writeFileSync(
      `${targetPath}.meta.json`,
      JSON.stringify({contentType: params.contentType}),
      'utf-8',
    );
    return {
      key: params.key,
      bucket: this.bucketName,
      mode: 'local-s3-store',
    };
  }

  async deleteObject(key: string): Promise<void> {
    this.configureFromEnv();
    if (!isValidS3Key(key)) return;

    if (this.mode === 'aws-s3' && this.client) {
      try {
        await this.client.send(
          new DeleteObjectCommand({
            Bucket: this.bucketName,
            Key: key,
          }),
        );
      } catch (err) {
        console.warn('S3 DeleteObject warning:', (err as Error).message);
      }
      return;
    }

    const targetPath = path.resolve(LOCAL_S3_DIR, key);
    if (targetPath.startsWith(LOCAL_S3_DIR + path.sep)) {
      fs.rmSync(targetPath, {force: true});
      fs.rmSync(`${targetPath}.meta.json`, {force: true});
    }
  }

  async getSignedReadUrl(
    key: string,
    signingSecret: string,
    expiresInSeconds = 3600,
  ): Promise<string> {
    this.configureFromEnv();
    if (!isValidS3Key(key)) return '';

    if (this.mode === 'aws-s3' && this.client) {
      try {
        return await getSignedUrl(
          this.client,
          new GetObjectCommand({
            Bucket: this.bucketName,
            Key: key,
          }),
          {expiresIn: expiresInSeconds},
        );
      } catch (err) {
        console.warn('S3 presign warning:', (err as Error).message);
        return '';
      }
    }

    const exp = Date.now() + expiresInSeconds * 1000;
    const sig = crypto
      .createHmac('sha256', signingSecret)
      .update(`${key}:${exp}`)
      .digest('base64url');
    return `/api/s3/local?key=${encodeURIComponent(key)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
  }

  readLocalObject(
    key: string,
  ): {buffer: Buffer; contentType: string} | null {
    if (!isValidS3Key(key)) return null;
    const targetPath = path.resolve(LOCAL_S3_DIR, key);
    if (!targetPath.startsWith(LOCAL_S3_DIR + path.sep)) return null;
    if (!fs.existsSync(targetPath)) return null;
    let contentType = 'application/octet-stream';
    try {
      const metaRaw = fs.readFileSync(`${targetPath}.meta.json`, 'utf-8');
      const meta = JSON.parse(metaRaw) as {contentType?: string};
      if (meta.contentType) contentType = meta.contentType;
    } catch {
      // fallback content type
    }
    return {
      buffer: fs.readFileSync(targetPath),
      contentType,
    };
  }
}

export const s3Storage = new S3StorageService();

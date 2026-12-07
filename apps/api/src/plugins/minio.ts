import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import {
  S3Client,
  CreateBucketCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { config } from '../shared/config.js';

declare module 'fastify' {
  interface FastifyInstance {
    s3: S3Client;
  }
}

const minioPlugin: FastifyPluginAsync = async (fastify) => {
  const s3 = new S3Client({
    endpoint: config.STORAGE_ENDPOINT,
    region: config.STORAGE_REGION,
    credentials: {
      accessKeyId: config.STORAGE_ACCESS_KEY,
      secretAccessKey: config.STORAGE_SECRET_KEY,
    },
    forcePathStyle: true, // Required for MinIO path-style bucket addressing
  });

  fastify.decorate('s3', s3);

  // Ensure the dispute-documents bucket exists on startup
  try {
    await s3.send(new HeadBucketCommand({ Bucket: config.STORAGE_BUCKET }));
    fastify.log.info({ bucket: config.STORAGE_BUCKET }, 'MinIO bucket already exists');
  } catch {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: config.STORAGE_BUCKET }));
      fastify.log.info({ bucket: config.STORAGE_BUCKET }, 'MinIO bucket created');
    } catch (createErr: unknown) {
      const errName = (createErr as { name?: string }).name ?? '';
      if (errName !== 'BucketAlreadyOwnedByYou' && errName !== 'BucketAlreadyExists') {
        fastify.log.warn({ err: createErr, bucket: config.STORAGE_BUCKET }, 'Could not create MinIO bucket');
      }
    }
  }

  fastify.addHook('onClose', async () => {
    s3.destroy();
  });
};

export default fp(minioPlugin, { name: 'minio' });

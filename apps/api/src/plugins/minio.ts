import fp from 'fastify-plugin';
import type { FastifyPluginAsync } from 'fastify';
import type { S3ClientConfig } from '@aws-sdk/client-s3';
import {
  S3Client,
  CreateBucketCommand,
  HeadBucketCommand,
} from '@aws-sdk/client-s3';
import { NodeHttpHandler } from '@smithy/node-http-handler';
import { config } from '../shared/config.js';

declare module 'fastify' {
  interface FastifyInstance {
    s3: S3Client;
  }
}

const s3Plugin: FastifyPluginAsync = async (fastify) => {
  const s3Config: S3ClientConfig = {
    region: config.AWS_REGION,
    credentials: {
      accessKeyId: config.AWS_ACCESS_KEY_ID,
      secretAccessKey: config.AWS_SECRET_ACCESS_KEY,
    },
    requestHandler: new NodeHttpHandler({
      connectionTimeout: 10_000,  // 10s to establish connection
      requestTimeout: 30_000,     // 30s for the full request (upload/download)
    }),
  };

  // S3_ENDPOINT is set for local dev (moto/localstack); unset for real AWS S3
  if (config.S3_ENDPOINT) {
    s3Config.endpoint = config.S3_ENDPOINT;
    s3Config.forcePathStyle = true; // required for path-style bucket addressing (moto/localstack)
  }

  const s3 = new S3Client(s3Config);
  fastify.decorate('s3', s3);

  // Ensure the bucket exists on startup (only needed for local dev; real S3 buckets are pre-created)
  if (config.S3_ENDPOINT) {
    try {
      await s3.send(new HeadBucketCommand({ Bucket: config.S3_BUCKET }));
      fastify.log.info({ bucket: config.S3_BUCKET }, 'S3 bucket already exists');
    } catch {
      try {
        await s3.send(new CreateBucketCommand({ Bucket: config.S3_BUCKET }));
        fastify.log.info({ bucket: config.S3_BUCKET }, 'S3 bucket created');
      } catch (createErr: unknown) {
        const errName = (createErr as { name?: string }).name ?? '';
        if (errName !== 'BucketAlreadyOwnedByYou' && errName !== 'BucketAlreadyExists') {
          fastify.log.warn({ err: createErr, bucket: config.S3_BUCKET }, 'Could not create S3 bucket');
        }
      }
    }
  }

  fastify.addHook('onClose', async () => {
    s3.destroy();
  });
};

export default fp(s3Plugin, { name: 'minio' });

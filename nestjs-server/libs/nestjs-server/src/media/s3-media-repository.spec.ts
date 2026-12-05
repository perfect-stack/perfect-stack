import { ConfigService } from '@nestjs/config';
import { MediaUtils } from './media-utils';
import { S3MediaRepository } from './s3-media-repository';

describe('S3MediaRepository', () => {
  it('configures S3Client with WHEN_REQUIRED checksums and optional region so presigned GetObject URLs omit x-amz-checksum-mode', async () => {
    const configService = {
      get: jest.fn((key: string) => {
        if (key === 'MEDIA_BUCKET_NAME') return 'test-capture-media-au';
        if (key === 'MEDIA_BUCKET_REGION') return 'ap-southeast-6';
        return undefined;
      }),
    } as unknown as ConfigService;

    const repo = new S3MediaRepository(configService, new MediaUtils());

    expect(await repo.client.config.requestChecksumCalculation()).toBe('WHEN_REQUIRED');
    expect(await repo.client.config.responseChecksumValidation()).toBe('WHEN_REQUIRED');
    expect(await repo.client.config.region()).toBe('ap-southeast-6');
  });

  it('omits x-amz-checksum-mode=ENABLED when generating a presigned GetObject URL', async () => {
    const prevAccessKey = process.env.AWS_ACCESS_KEY_ID;
    const prevSecretKey = process.env.AWS_SECRET_ACCESS_KEY;
    process.env.AWS_ACCESS_KEY_ID = 'AKIAIOSFODNN7EXAMPLE';
    process.env.AWS_SECRET_ACCESS_KEY = 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY';

    try {
      const configService = {
        get: jest.fn((key: string) => {
          if (key === 'MEDIA_BUCKET_NAME') return 'test-capture-media-au';
          if (key === 'MEDIA_BUCKET_REGION') return 'ap-southeast-6';
          return undefined;
        }),
      } as unknown as ConfigService;

      const repo = new S3MediaRepository(configService, new MediaUtils());
      const url = await repo.locateFile('ev-1/m-1.jpg');

      expect(url).toContain('https://test-capture-media-au.s3.ap-southeast-6.amazonaws.com/ev-1/m-1.jpg');
      expect(url).not.toContain('x-amz-checksum-mode=ENABLED');
    } finally {
      if (prevAccessKey === undefined) {
        delete process.env.AWS_ACCESS_KEY_ID;
      } else {
        process.env.AWS_ACCESS_KEY_ID = prevAccessKey;
      }
      if (prevSecretKey === undefined) {
        delete process.env.AWS_SECRET_ACCESS_KEY;
      } else {
        process.env.AWS_SECRET_ACCESS_KEY = prevSecretKey;
      }
    }
  });
});

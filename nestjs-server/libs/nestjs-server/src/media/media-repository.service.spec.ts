import { ForbiddenException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LocalMediaRepository } from './local-media-repository';
import { MediaRepositoryService } from './media-repository.service';
import { S3MediaRepository } from './s3-media-repository';

describe('MediaRepositoryService', () => {
  let configService: ConfigService;
  let localRepo: jest.Mocked<LocalMediaRepository>;
  let s3Repo: jest.Mocked<S3MediaRepository>;
  let service: MediaRepositoryService;

  beforeEach(() => {
    configService = {
      get: jest.fn((key: string) => (key === 'MEDIA_REPOSITORY' ? 'local' : undefined)),
    } as any;
    localRepo = {
      fileExists: jest.fn().mockResolvedValue(true),
      locateFile: jest.fn().mockResolvedValue('/download/ev-1/m-1.jpg'),
      downloadFile: jest.fn().mockResolvedValue(Buffer.from('image-bytes')),
      createFile: jest.fn(),
      uploadFile: jest.fn(),
      commitFile: jest.fn(),
      deleteFile: jest.fn(),
    } as any;
    s3Repo = {} as any;
    service = new MediaRepositoryService(configService, localRepo, s3Repo);
  });

  it('allows locateFile and downloadFile when no access validator is registered', async () => {
    await expect(service.locateFile('ev-1/m-1.jpg')).resolves.toBe('/download/ev-1/m-1.jpg');
    await expect(service.downloadFile('ev-1/m-1.jpg')).resolves.toEqual(Buffer.from('image-bytes'));
    expect(localRepo.locateFile).toHaveBeenCalledWith('ev-1/m-1.jpg');
    expect(localRepo.downloadFile).toHaveBeenCalledWith('ev-1/m-1.jpg');
  });

  it('invokes access validator before locateFile and downloadFile and blocks repository access when rejected', async () => {
    const validator = jest.fn(async (filePath: string) => {
      if (filePath.includes('human')) {
        throw new ForbiddenException({
          statusCode: 403,
          code: 'HUMAN_REDACTED',
          message: 'Human sightings are redacted',
        });
      }
    });

    service.registerAccessValidator(validator);

    await expect(service.locateFile('ev-1/human.jpg')).rejects.toThrow(ForbiddenException);
    await expect(service.downloadFile('ev-1/human.jpg')).rejects.toThrow(ForbiddenException);
    expect(validator).toHaveBeenNthCalledWith(1, 'ev-1/human.jpg', 'locate');
    expect(validator).toHaveBeenNthCalledWith(2, 'ev-1/human.jpg', 'download');
    expect(localRepo.locateFile).not.toHaveBeenCalled();
    expect(localRepo.downloadFile).not.toHaveBeenCalled();

    await expect(service.locateFile('ev-1/kiwi.jpg')).resolves.toBe('/download/ev-1/m-1.jpg');
    await expect(service.downloadFile('ev-1/kiwi.jpg')).resolves.toEqual(Buffer.from('image-bytes'));
    expect(localRepo.locateFile).toHaveBeenCalledWith('ev-1/kiwi.jpg');
    expect(localRepo.downloadFile).toHaveBeenCalledWith('ev-1/kiwi.jpg');
  });
});

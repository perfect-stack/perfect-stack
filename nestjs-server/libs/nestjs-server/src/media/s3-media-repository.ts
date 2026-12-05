import {MediaRepositoryInterface} from "./media-repository.interface";
import {
    CopyObjectCommand,
    DeleteObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    PutObjectCommand,
    S3Client
} from "@aws-sdk/client-s3";
import {Injectable, Logger} from "@nestjs/common";
import {MediaUtils} from "./media-utils";

import * as Buffer from "node:buffer";
import {getSignedUrl} from "@aws-sdk/s3-request-presigner";
import {CreateFileResponse} from "./create-file-response";
import {ConfigService} from "@nestjs/config";

@Injectable()
export class S3MediaRepository implements MediaRepositoryInterface {

    private readonly logger = new Logger(S3MediaRepository.name);

    readonly BUCKET_NAME;
    readonly client: S3Client;


    constructor(protected configService: ConfigService,
                protected mediaUtils: MediaUtils) {
        this.BUCKET_NAME = configService.get('MEDIA_BUCKET_NAME');
        const region = configService.get('MEDIA_BUCKET_REGION');
        this.client = new S3Client({
            ...(region ? { region } : {}),
            requestChecksumCalculation: 'WHEN_REQUIRED',
            responseChecksumValidation: 'WHEN_REQUIRED',
        });
        this.logger.log('Media BUCKET_NAME: ' + this.BUCKET_NAME);
    }

    private parseBucketAndKey(filePath: string): { bucket: string; key: string } {
        const trimmed = (filePath || '').trim();
        const arnMatch = trimmed.match(/^arn:aws:s3:::([^/]+)\/(.+)$/i);
        if (arnMatch) {
            return {
                bucket: arnMatch[1] || this.BUCKET_NAME,
                key: arnMatch[2].replace(/^\/+/, ''),
            };
        }
        const uriMatch = trimmed.match(/^s3:\/\/([^/]+)\/(.+)$/i);
        if (uriMatch) {
            return {
                bucket: uriMatch[1] || this.BUCKET_NAME,
                key: uriMatch[2].replace(/^\/+/, ''),
            };
        }
        return {
            bucket: this.BUCKET_NAME,
            key: trimmed.replace(/^\/+/, ''),
        };
    }

    fileExists(filePath: string): Promise<boolean> {
        return Promise.resolve(false);
    }

    locateFile(filePath: string): Promise<string> {
        if(filePath) {
            // TODO: should we validate that the file exists using S3 directly first?
            this.logger.log(`locateFile: ${filePath}`);
            const { bucket, key } = this.parseBucketAndKey(filePath);
            const command = new GetObjectCommand({Bucket: bucket, Key: key});
            return getSignedUrl(this.client, command, {expiresIn: 3600});
        }
        else {
            throw new Error('locateFile: filePath is required');
        }
    }

    downloadFile(filePath: string): Promise<Buffer> {
        throw new Error("Unexpected method call. This method is deliberately not implemented since caller should have presigned URL");
    }

    async createFile(filename: string): Promise<CreateFileResponse> {
        const contentType = this.mediaUtils.toContentType(filename);
        const resourceKey = this.mediaUtils.createTempFile(filename);
        if(contentType && resourceKey) {
            const command = new PutObjectCommand({
                Bucket: this.BUCKET_NAME,
                Key: resourceKey,
                ContentType: contentType
            });
            const resourceUrl = await getSignedUrl(this.client, command, {expiresIn: 3600});
            return {resourceKey, resourceUrl};
        }
        else {
            throw new Error(`ContentType or resourceKey is not defined: ${contentType}, ${resourceKey}`);
        }
    }

    uploadFile(filePath: string, content: any): Promise<void> {
        throw new Error("Unexpected method call. This method is deliberately not implemented since caller should have presigned URL");
    }

    async commitFile(filePath: string): Promise<string> {
        // check filePath is a temp path
        const { bucket, key } = this.parseBucketAndKey(filePath);
        console.log(`commitFile: ${filePath} (bucket=${bucket}, key=${key})`);
        if(key.startsWith('Temp/')) {
            const tempKey = key;
            const finalKey = this.mediaUtils.convertTempPathToMediaPath(key); // e.g., Image/uuid.png

            try {
                // 2. Check if the temporary object exists using HeadObject
                const headCmd = new HeadObjectCommand({
                    Bucket: bucket,
                    Key: tempKey,
                });
                await this.client.send(headCmd);
                this.logger.debug(`Temporary object found: ${tempKey}`);

                // 3. Copy the object from the temporary location to the final location
                const copyCmd = new CopyObjectCommand({
                    Bucket: bucket,
                    CopySource: `${bucket}/${tempKey}`,
                    Key: finalKey,
                });
                await this.client.send(copyCmd);
                this.logger.log(`Successfully copied S3 object from ${tempKey} to ${finalKey}`);

                // 4. IMPORTANT: Delete the temporary object after successful copy
                const deleteCmd = new DeleteObjectCommand({
                    Bucket: bucket,
                    Key: tempKey,
                });
                await this.client.send(deleteCmd);
                this.logger.log(`Successfully deleted temporary S3 object: ${tempKey}`);

                // 5. Return the final key (path)
                return finalKey;

            } catch (error) {
                if (error.name === 'NotFound') {
                    this.logger.error(`Commit failed: Temporary S3 object "${tempKey}" does not exist.`);
                    return null;
                } else {
                    this.logger.error(`Error committing S3 file from ${tempKey} to ${finalKey}:`, error);
                    throw new Error(`Failed to commit file: ${error.message || 'Unknown S3 error'}`);
                }
            }
        }
        else {
            throw new Error(`File ${filePath} does not start with Temp/`)
        }
    }

    async deleteFile(filePath: string): Promise<void> {
        const { bucket, key } = this.parseBucketAndKey(filePath);
        this.logger.warn(`Attempting to delete S3 object: ${key} (bucket=${bucket})`);

        const deleteCmd = new DeleteObjectCommand({
            Bucket: bucket,
            Key: key,
        });

        try {
            await this.client.send(deleteCmd);
            this.logger.warn(`Successfully deleted S3 object: ${key}`);
        } catch (error) {
            if (error.name === 'NoSuchKey' || error.name === 'NotFound') {
                this.logger.warn(`Attempted to delete S3 object, but it does not exist (or was already deleted): ${key}`);
                return;
            } else {
                this.logger.error(`Error deleting S3 object ${key}:`, error);
                throw new Error(`Unable to delete file ${key}: ${error.message || 'Unknown S3 error'}`);
            }
        }
    }
}

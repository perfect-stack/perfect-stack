import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { STACK_CONFIG } from '../../../../ngx-perfect-stack-config';
import { DefaultMediaDataProvider } from './default-media-data-provider.service';

describe('DefaultMediaDataProvider', () => {
  let provider: DefaultMediaDataProvider;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DefaultMediaDataProvider,
        { provide: STACK_CONFIG, useValue: { apiUrl: 'http://test/api' } },
      ],
    });
    provider = TestBed.inject(DefaultMediaDataProvider);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('maps 403 HUMAN_REDACTED locate error into structured mediaStatus', (done) => {
    provider.resolveUrl({ id: 'm-1', path: 'ev-1/m-1.jpg' }, null, {} as any).subscribe({
      next: () => fail('Expected error'),
      error: (err) => {
        expect(err.mediaStatus).toBe('human_redacted');
        expect(err.mediaStatusMessage).toBe('Human sightings are redacted');
        done();
      },
    });

    const req = httpMock.expectOne('http://test/api/media/locate/ev-1/m-1.jpg');
    req.flush(
      JSON.stringify({ code: 'HUMAN_REDACTED', message: 'Human sightings are redacted' }),
      { status: 403, statusText: 'Forbidden' },
    );
  });

  it('maps 403 IDENTIFICATION_PENDING locate error into structured mediaStatus', (done) => {
    provider.resolveUrl({ id: 'm-2', path: 'ev-1/m-2.jpg' }, null, {} as any).subscribe({
      next: () => fail('Expected error'),
      error: (err) => {
        expect(err.mediaStatus).toBe('pending_identification');
        expect(err.mediaStatusMessage).toBe('Identification pending');
        done();
      },
    });

    const req = httpMock.expectOne('http://test/api/media/locate/ev-1/m-2.jpg');
    req.flush(
      JSON.stringify({ code: 'IDENTIFICATION_PENDING', message: 'Identification pending' }),
      { status: 403, statusText: 'Forbidden' },
    );
  });

  it('returns presigned http(s) URLs directly without fetching a Blob', (done) => {
    const presignedUrl = 'https://test-capture-media-au.s3.ap-southeast-6.amazonaws.com/ev-1/m-3.jpg?X-Amz-Signature=abc';

    provider.resolveUrl({ id: 'm-3', path: 'ev-1/m-3.jpg' }, null, {} as any).subscribe({
      next: (resolved) => {
        expect(resolved).toBe(presignedUrl);
        done();
      },
      error: (err) => fail(`Unexpected error: ${err}`),
    });

    const locateReq = httpMock.expectOne('http://test/api/media/locate/ev-1/m-3.jpg');
    expect(locateReq.request.method).toBe('GET');
    locateReq.flush(presignedUrl);

    httpMock.expectNone(presignedUrl);
  });

  it('fetches relative download paths as a Blob and returns a SafeUrl', (done) => {
    const blob = new Blob(['image-bytes'], { type: 'image/jpeg' });
    const createObjectUrlSpy = spyOn(URL, 'createObjectURL').and.returnValue('blob:http://test/mock-id');

    provider.resolveUrl({ id: 'm-4', path: 'ev-1/m-4.jpg' }, null, {} as any).subscribe({
      next: (resolved) => {
        expect(createObjectUrlSpy).toHaveBeenCalledWith(blob);
        expect(String(resolved)).toContain('blob:http://test/mock-id');
        done();
      },
      error: (err) => fail(`Unexpected error: ${err}`),
    });

    const locateReq = httpMock.expectOne('http://test/api/media/locate/ev-1/m-4.jpg');
    locateReq.flush('/download/ev-1/m-4.jpg');

    const downloadReq = httpMock.expectOne('http://test/api/media/download/ev-1/m-4.jpg');
    expect(downloadReq.request.responseType).toBe('blob');
    downloadReq.flush(blob);
  });
});


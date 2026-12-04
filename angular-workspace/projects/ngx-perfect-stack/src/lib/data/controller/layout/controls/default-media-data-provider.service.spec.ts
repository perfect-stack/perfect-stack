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
});

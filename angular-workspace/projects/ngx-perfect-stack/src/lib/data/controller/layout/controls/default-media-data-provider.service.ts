import { Inject, Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { catchError, map, Observable, of, switchMap, throwError } from 'rxjs';
import { UntypedFormArray, UntypedFormGroup } from '@angular/forms';
import { FormContext } from '../../../../data/data-edit/form-service/form.service';
import { CellAttribute } from '../../../../meta/page/meta-page-service/meta-page.service';
import { NgxPerfectStackConfig, STACK_CONFIG } from '../../../../ngx-perfect-stack-config';
import { withDIY } from '../../../../authentication/auth-interceptor';
import {
  MediaDataProvider,
  MediaImageStatus,
  MediaItem,
  MediaPageQuery,
  MediaPageResult
} from './media-data-provider';

/**
 * Default MediaDataProvider implementation.
 * Reads media items from the parent entity's UntypedFormArray attribute
 * and downloads media via perfect-stack's default /media/locate and /media endpoints.
 */
@Injectable({
  providedIn: 'root'
})
export class DefaultMediaDataProvider implements MediaDataProvider {

  constructor(
    private readonly http: HttpClient,
    private readonly sanitizer: DomSanitizer,
    @Inject(STACK_CONFIG)
    protected readonly stackConfig: NgxPerfectStackConfig
  ) {}

  loadMedia(
    ctx: FormContext | null,
    cell: CellAttribute,
    query: MediaPageQuery,
    formGroup?: UntypedFormGroup | null
  ): Observable<MediaPageResult> {
    const attributeName = cell?.attribute?.name;
    const formArray = formGroup && attributeName
      ? (formGroup.get(attributeName) as UntypedFormArray)
      : null;

    if (!formArray || formArray.length === 0) {
      return of({ items: [], totalCount: 0 });
    }

    const totalCount = formArray.length;
    const start = (query.pageNumber - 1) * query.pageSize;
    const end = Math.min(start + query.pageSize, totalCount);

    if (start >= totalCount) {
      return of({ items: [], totalCount });
    }

    const slice = formArray.controls.slice(start, end);
    const items: MediaItem[] = slice.map(ctrl => {
      const fg = ctrl as UntypedFormGroup;
      const path = (fg.controls['s3_arn'] ?? fg.controls['path'])?.value;
      const comments = fg.controls['comments']?.value;
      const mimeType = (fg.controls['mime'] ?? fg.controls['mime_type'])?.value;
      const id = fg.controls['id']?.value;

      return {
        id,
        path,
        comments,
        mimeType,
        data: fg.value
      };
    });

    return of({ items, totalCount });
  }

  resolveUrl(
    item: MediaItem,
    ctx: FormContext | null,
    cell: CellAttribute
  ): Observable<SafeUrl | string> {
    if (item.status === 'human_redacted' || item.status === 'pending_identification') {
      const blockedErr: any = new Error(item.statusMessage || item.status);
      blockedErr.mediaStatus = item.status;
      blockedErr.mediaStatusMessage = item.statusMessage;
      return throwError(() => blockedErr);
    }

    const path = item.path || item.url;
    if (!path) {
      return throwError(() => new Error('[DefaultMediaDataProvider] No path or url available for item'));
    }

    const locateUrl = `${this.stackConfig.apiUrl}/media/locate/${path}`;
    return this.http.get(locateUrl, { responseType: 'text' }).pipe(
      switchMap((downloadPath: string) => {
        if (!downloadPath) {
          return throwError(() => new Error(`[DefaultMediaDataProvider] Unable to locate file: ${path}`));
        }
        const isPresigned = downloadPath.startsWith('http');
        const finalUrl = isPresigned
          ? downloadPath
          : `${this.stackConfig.apiUrl}/media${downloadPath}`;

        const options = isPresigned
          ? { responseType: 'blob' as const, context: withDIY() }
          : { responseType: 'blob' as const };

        return this.http.get(finalUrl, options).pipe(
          map(blob => {
            const rawUrl = URL.createObjectURL(blob);
            return this.sanitizer.bypassSecurityTrustUrl(rawUrl);
          })
        );
      }),
      catchError((err: unknown) => {
        const enriched = this.enrichBlockedMediaError(err);
        return throwError(() => enriched);
      })
    );
  }

  private enrichBlockedMediaError(err: unknown): any {
    if (err instanceof HttpErrorResponse && err.status === 403) {
      let payload: any = err.error;
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload);
        } catch {
          payload = null;
        }
      }
      const code = payload?.code;
      let mediaStatus: MediaImageStatus | undefined;
      let defaultMessage: string | undefined;
      if (code === 'HUMAN_REDACTED') {
        mediaStatus = 'human_redacted';
        defaultMessage = 'Human sightings are redacted';
      } else if (code === 'IDENTIFICATION_PENDING') {
        mediaStatus = 'pending_identification';
        defaultMessage = 'Identification pending';
      }
      if (mediaStatus) {
        return Object.assign(new Error(payload?.message || defaultMessage), {
          cause: err,
          status: 403,
          mediaStatus,
          mediaStatusMessage: payload?.message || defaultMessage,
        });
      }
    }
    return err;
  }
}

import {
  ChangeDetectorRef,
  Component,
  Inject,
  Injector,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Optional,
  reflectComponentType,
  SecurityContext,
  SimpleChanges,
  TemplateRef,
  Type,
  ViewChild
} from '@angular/core';
import { CellAttribute } from '../../../../../meta/page/meta-page-service/meta-page.service';
import { ControlValueAccessor, UntypedFormArray, UntypedFormGroup } from '@angular/forms';
import { FormContext, FormControlWithAttribute, FormService } from '../../../../data-edit/form-service/form.service';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { Subject, Subscription, takeUntil } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { NgbModal, NgbModalRef } from '@ng-bootstrap/ng-bootstrap';
import { FormGroupService } from '../../../../data-edit/form-service/form-group.service';
import { AttributeType, ComparisonOperator, MetaEntity, VisibilityType } from '../../../../../domain/meta.entity';
import { MetaPage } from '../../../../../domain/meta.page';
import { MetaEntityService } from '../../../../../meta/entity/meta-entity-service/meta-entity.service';
import { MetaPageService } from '../../../../../meta/page/meta-page-service/meta-page.service';
import { NgxPerfectStackConfig, STACK_CONFIG } from '../../../../../ngx-perfect-stack-config';
import {
  MEDIA_DATA_PROVIDERS,
  MediaDataProvider,
  MediaImageStatus,
  MediaItem,
  MediaPageQuery,
  MediaPageResult
} from '../media-data-provider';
import { DefaultMediaDataProvider } from '../default-media-data-provider.service';
import { UploadDialogComponent, UploadedMediaFile } from '../media-control/upload-dialog/upload-dialog.component';

export interface GalleryItem {
  id: any;
  path: string;
  originalFilename?: string;
  comments?: string;
  mimeType?: string;
  imageSrc: SafeUrl | string | null;
  status: MediaImageStatus;
  statusMessage?: string;
  isLoading: boolean;
  hasError: boolean;
  index: number;
  data?: any;
  footerInputs?: Record<string, any>;
}

@Component({
  selector: 'lib-media-gallery-control',
  templateUrl: './media-gallery-control.component.html',
  styleUrls: ['./media-gallery-control.component.css'],
  standalone: false
})
export class MediaGalleryControlComponent implements OnInit, OnChanges, OnDestroy, ControlValueAccessor {

  @Input()
  mode: string | null;

  @Input()
  cell: CellAttribute;

  @Input()
  formGroup: UntypedFormGroup;

  @Input()
  ctx: FormContext;

  @ViewChild('lightboxModal')
  lightboxModalRef?: TemplateRef<any>;

  @ViewChild('commentModal')
  commentModalRef?: TemplateRef<any>;

  metaEntityMap: Map<string, MetaEntity>;
  metaPageMap: Map<string, MetaPage>;

  pageNumber = 1;
  pageItems: GalleryItem[] = [];
  totalItemCount = 0;

  readonly rowOptions = [1, 2, 3];
  selectedRows: number | null = null;

  activeLightboxItem: GalleryItem | null = null;
  commentFormGroup: UntypedFormGroup | null = null;
  editingCommentIndex: number | null = null;

  readonly commentCell: CellAttribute = {
    width: '12',
    height: '4',
    attributeName: 'comments',
    component: 'TextArea',
    attribute: {
      name: 'comments',
      label: 'Comments',
      description: '',
      type: AttributeType.Html,
      visibility: VisibilityType.Optional,
      comparisonField: '',
      comparisonOperator: ComparisonOperator.Equals,
      relationshipTarget: '',
      typeaheadSearch: [],
      discriminator: null as any,
      enumeration: [],
      unitOfMeasure: '',
      scale: '',
      rules: [],
    },
  };

  private destroy$ = new Subject<void>();
  private formChangesSub?: Subscription;
  private providerFilterSub?: Subscription;
  private pageSubscriptions = new Subscription();
  private imageCache = new Map<string, { safeUrl: SafeUrl | string; rawUrl?: string }>();

  constructor(
    private injector: Injector,
    private defaultProvider: DefaultMediaDataProvider,
    @Optional()
    @Inject(MEDIA_DATA_PROVIDERS)
    private readonly providerMap: Map<string, MediaDataProvider> | null,
    private http: HttpClient,
    private sanitizer: DomSanitizer,
    private modalService: NgbModal,
    @Inject(STACK_CONFIG)
    protected readonly stackConfig: NgxPerfectStackConfig,
    protected readonly metaEntityService: MetaEntityService,
    protected readonly metaPageService: MetaPageService,
    protected readonly formService: FormService,
    protected readonly formGroupService: FormGroupService,
    private cdr: ChangeDetectorRef
  ) {}

  ngOnInit(): void {
    this.metaEntityService.metaEntityMap$
      .pipe(takeUntil(this.destroy$))
      .subscribe(map => {
        this.metaEntityMap = map;
      });

    this.metaPageService.metaPageMap$
      .pipe(takeUntil(this.destroy$))
      .subscribe(map => {
        this.metaPageMap = map;
      });

    this.subscribeToFormChanges();
    this.subscribeToProviderFilterChanges();
    this.loadPage(1);
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['cell'] && !changes['cell'].firstChange) {
      this.selectedRows = null;
    }
    if (changes['cell'] || changes['formGroup'] || changes['ctx']) {
      this.subscribeToFormChanges();
      if (changes['cell'] || changes['ctx']) {
        this.subscribeToProviderFilterChanges();
      }
      this.loadPage(this.pageNumber);
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
    this.formChangesSub?.unsubscribe();
    this.providerFilterSub?.unsubscribe();
    this.pageSubscriptions.unsubscribe();

    // Revoke all cached object URLs to release memory
    this.imageCache.forEach(cached => {
      if (cached.rawUrl) {
        URL.revokeObjectURL(cached.rawUrl);
      }
    });
    this.imageCache.clear();
  }

  private getProvider(): MediaDataProvider {
    const name = this.cell?.dataProvider;
    if (name) {
      if (this.providerMap && this.providerMap.has(name)) {
        return this.providerMap.get(name)!;
      }
      try {
        const custom = this.injector.get<MediaDataProvider>(name as any, null as any);
        if (custom) {
          return custom;
        }
      } catch (err) {
        console.warn(`[MediaGalleryControl] Could not resolve provider "${name}" from Injector:`, err);
      }
    }
    return this.defaultProvider;
  }

  private subscribeToFormChanges(): void {
    this.formChangesSub?.unsubscribe();
    if (this.attributes) {
      this.formChangesSub = this.attributes.valueChanges
        .pipe(takeUntil(this.destroy$))
        .subscribe(() => {
          this.loadPage(this.pageNumber);
        });
    }
  }

  private subscribeToProviderFilterChanges(): void {
    this.providerFilterSub?.unsubscribe();
    const provider = this.getProvider();
    if (provider?.filterChanges$) {
      this.providerFilterSub = provider.filterChanges$
        .pipe(takeUntil(this.destroy$))
        .subscribe((targetCtx) => {
          if (!targetCtx || !this.ctx || targetCtx === this.ctx) {
            this.loadPage(1);
          }
        });
    }
  }

  get metaEntityName(): string | undefined {
    return this.cell?.attribute?.relationshipTarget;
  }

  get attributes(): UntypedFormArray | null {
    return this.formGroup && this.cell && this.cell.attribute
      ? (this.formGroup.get(this.cell.attribute.name) as UntypedFormArray)
      : null;
  }

  get isEditable(): boolean {
    return !this.cell?.dataProvider
      && !this.cell?.displayOnly
      && !!this.mode
      && this.mode !== 'view'
      && !!this.attributes;
  }

  get isHiddenWhenEmptyInView(): boolean {
    return !!this.cell?.hideWhenEmpty && this.mode === 'view' && this.totalItems === 0;
  }

  get isCompactEmptyInEdit(): boolean {
    return !!this.cell?.hideWhenEmpty && this.isEditable && this.totalItems === 0;
  }

  get cols(): number {
    const val = parseInt(this.cell?.media_cols || '', 10);
    return isNaN(val) || val <= 0 ? 4 : val;
  }

  get defaultRows(): number {
    const val = parseInt(this.cell?.media_rows || '', 10);
    return isNaN(val) || val <= 0 ? 1 : val;
  }

  get rows(): number {
    return this.selectedRows ?? this.defaultRows;
  }

  get pageSize(): number {
    return this.cols * this.rows;
  }

  get totalItems(): number {
    if (this.cell?.dataProvider) {
      return this.totalItemCount;
    }
    return this.attributes ? this.attributes.length : this.totalItemCount;
  }

  get totalPages(): number {
    return Math.ceil(this.totalItems / this.pageSize) || 1;
  }

  get startIndex(): number {
    return (this.pageNumber - 1) * this.pageSize;
  }

  get endIndex(): number {
    return Math.min(this.startIndex + this.pageSize, this.totalItems);
  }

  get cardFooterComponent(): Type<any> | null {
    return (this.cell?.componentData as any)?.cardFooterComponent ?? null;
  }

  private buildFooterInputs(galleryItem: GalleryItem): Record<string, any> {
    const footerComponent = this.cardFooterComponent;
    if (!footerComponent) {
      return {};
    }

    const candidateInputs: Record<string, any> = {
      item: galleryItem,
      ctx: this.ctx ?? null,
      cell: this.cell,
      mode: this.mode ?? null,
    };

    const mirror = reflectComponentType(footerComponent);
    if (!mirror) {
      return candidateInputs;
    }

    const declaredInputs = new Set(mirror.inputs.map(input => input.templateName));
    const filteredInputs: Record<string, any> = {};
    for (const [key, value] of Object.entries(candidateInputs)) {
      if (declaredInputs.has(key)) {
        filteredInputs[key] = value;
      }
    }
    return filteredInputs;
  }

  get gridTemplateColumns(): string {
    return `repeat(${this.cols}, minmax(0, 1fr))`;
  }

  setRows(rowCount: number): void {
    if (this.rows !== rowCount) {
      this.selectedRows = rowCount;
      this.loadPage(1);
    }
  }

  onPageChange(page: number): void {
    this.loadPage(page);
  }

  loadPage(targetPage: number): void {
    if (targetPage < 1) {
      targetPage = 1;
    }
    this.pageNumber = targetPage;

    // Cancel ongoing requests from previous page
    this.pageSubscriptions.unsubscribe();
    this.pageSubscriptions = new Subscription();

    const provider = this.getProvider();
    const query: MediaPageQuery = {
      pageNumber: this.pageNumber,
      pageSize: this.pageSize
    };

    const loadSub = provider.loadMedia(this.ctx, this.cell, query, this.formGroup).subscribe({
      next: (result: MediaPageResult) => {
        this.totalItemCount = result?.totalCount || 0;
        const maxPage = this.totalPages;
        if (this.pageNumber > maxPage && maxPage > 0) {
          this.pageNumber = maxPage;
        }

        const items = result?.items || [];
        const start = (this.pageNumber - 1) * this.pageSize;

        this.pageItems = items.map((item, i) => {
          const pathOrUrl = item.path || item.url || '';
          const status: MediaImageStatus = item.status ?? 'available';
          const isBlocked = status === 'human_redacted' || status === 'pending_identification';
          const galleryItem: GalleryItem = {
            id: item.id,
            path: pathOrUrl,
            originalFilename: item.data?.original_filename,
            comments: item.comments,
            mimeType: item.mimeType,
            imageSrc: null,
            status,
            statusMessage: item.statusMessage,
            isLoading: !isBlocked && status !== 'error' && !!pathOrUrl,
            hasError: status === 'error',
            index: start + i,
            data: item.data
          };
          galleryItem.footerInputs = this.buildFooterInputs(galleryItem);
          return galleryItem;
        });

        this.pageItems.forEach((galleryItem, idx) => {
          const rawItem = items[idx];
          const cacheKey = rawItem.path || rawItem.url || (rawItem.id != null ? String(rawItem.id) : null);
          if (galleryItem.status === 'human_redacted' || galleryItem.status === 'pending_identification') {
            if (cacheKey && this.imageCache.has(cacheKey)) {
              const stale = this.imageCache.get(cacheKey);
              if (stale?.rawUrl) {
                URL.revokeObjectURL(stale.rawUrl);
              }
              this.imageCache.delete(cacheKey);
            }
            galleryItem.imageSrc = null;
            galleryItem.isLoading = false;
            galleryItem.hasError = false;
            return;
          }

          if (galleryItem.status === 'error' || !cacheKey) {
            galleryItem.isLoading = false;
            return;
          }

          if (this.imageCache.has(cacheKey)) {
            const cached = this.imageCache.get(cacheKey)!;
            galleryItem.imageSrc = cached.safeUrl;
            galleryItem.isLoading = false;
          } else {
            this.resolveImage(galleryItem, rawItem, provider, cacheKey);
          }
        });

        this.cdr.detectChanges();
      },
      error: (err) => {
        console.error('[MediaGalleryControl] Failed to load media items from provider:', err);
        this.pageItems = [];
        this.totalItemCount = 0;
        this.cdr.detectChanges();
      }
    });

    this.pageSubscriptions.add(loadSub);
  }

  private resolveImage(
    galleryItem: GalleryItem,
    rawItem: MediaItem,
    provider: MediaDataProvider,
    cacheKey: string
  ): void {
    if (provider.resolveUrl) {
      const resolveSub = provider.resolveUrl(rawItem, this.ctx, this.cell).subscribe({
        next: (resolvedUrl: SafeUrl | string) => {
          if (resolvedUrl) {
            this.imageCache.set(cacheKey, { safeUrl: resolvedUrl });
            galleryItem.imageSrc = resolvedUrl;
            galleryItem.status = 'available';
            galleryItem.hasError = false;
          } else {
            galleryItem.imageSrc = null;
            galleryItem.status = 'error';
            galleryItem.hasError = true;
          }
          galleryItem.isLoading = false;
          this.cdr.detectChanges();
        },
        error: (err) => {
          galleryItem.isLoading = false;
          if (err?.mediaStatus === 'human_redacted' || err?.mediaStatus === 'pending_identification') {
            galleryItem.status = err.mediaStatus;
            galleryItem.statusMessage = err.mediaStatusMessage;
            galleryItem.hasError = false;
            galleryItem.imageSrc = null;
          } else {
            console.error(`[MediaGalleryControl] Failed to resolve media URL for ${cacheKey}:`, err);
            galleryItem.status = 'error';
            galleryItem.hasError = true;
          }
          this.cdr.detectChanges();
        }
      });
      this.pageSubscriptions.add(resolveSub);
    } else if (rawItem.url) {
      this.imageCache.set(cacheKey, { safeUrl: rawItem.url });
      galleryItem.imageSrc = rawItem.url;
      galleryItem.status = 'available';
      galleryItem.isLoading = false;
      this.cdr.detectChanges();
    } else {
      galleryItem.isLoading = false;
      galleryItem.status = 'error';
      galleryItem.hasError = true;
      this.cdr.detectChanges();
    }
  }

  hasComments(item: GalleryItem | null): boolean {
    const html = item?.comments;
    if (!html) {
      return false;
    }
    const stripped = html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/gi, ' ')
      .trim();
    return stripped.length > 0;
  }

  getSanitizedComments(item: GalleryItem | null): string {
    if (!item?.comments) {
      return '';
    }
    return this.sanitizer.sanitize(SecurityContext.HTML, item.comments) || '';
  }

  openLightbox(item: GalleryItem): void {
    if (
      item.status !== 'available' ||
      !item.imageSrc ||
      item.hasError ||
      !this.lightboxModalRef
    ) {
      return;
    }
    this.activeLightboxItem = item;
    const modalRef = this.modalService.open(this.lightboxModalRef, {
      size: 'xl',
      centered: true,
    });
    modalRef.result.finally(() => {
      this.activeLightboxItem = null;
    });
  }

  onUpload(): void {
    if (!this.isEditable || !this.metaEntityName || !this.mode || !this.attributes) {
      return;
    }

    const modalRef = this.modalService.open(UploadDialogComponent);
    modalRef.componentInstance.accept = this.cell?.accept ?? 'image/*';
    modalRef.closed.subscribe((uploadedFiles: (UploadedMediaFile | string)[]) => {
      if (!uploadedFiles?.length || !this.attributes || !this.metaEntityName || !this.mode) {
        return;
      }

      for (const nextFile of uploadedFiles) {
        const resourceKey = typeof nextFile === 'string' ? nextFile : nextFile.resourceKey;
        const formGroup = this.formGroupService.createFormGroup(
          this.mode,
          this.metaEntityName,
          this.metaPageMap,
          this.metaEntityMap,
          null
        );

        const pathControl = formGroup.controls['s3_arn'] ?? formGroup.controls['path'];
        pathControl?.setValue(resourceKey);

        if (typeof nextFile !== 'string') {
          formGroup.controls['original_filename']?.setValue(nextFile.originalFilename);
          const mimeControl = formGroup.controls['mime'] ?? formGroup.controls['mime_type'];
          mimeControl?.setValue(nextFile.mimeType);
        }

        formGroup.controls['delete_when_unlinked']?.setValue(true);
        this.attributes.push(formGroup);
      }

      this.formGroup?.markAsDirty();
      this.onChange(this.attributes.value);
      this.loadPage(this.totalPages);
      this.cdr.detectChanges();
    });
  }

  openEditComments(item: GalleryItem, event: Event): void {
    event.stopPropagation();
    if (!this.isEditable || !this.attributes || !this.commentModalRef) {
      return;
    }

    const itemFormGroup = this.attributes.at(item.index) as UntypedFormGroup | undefined;
    if (!itemFormGroup) {
      return;
    }

    const currentComments = itemFormGroup.controls['comments']?.value ?? item.comments ?? '';
    const commentControl = new FormControlWithAttribute(currentComments);
    commentControl.attribute = this.commentCell.attribute!;
    this.commentFormGroup = new UntypedFormGroup({
      comments: commentControl,
    });
    this.editingCommentIndex = item.index;

    const modalRef = this.modalService.open(this.commentModalRef, {
      size: 'lg',
      centered: true,
    });
    modalRef.result.finally(() => {
      this.commentFormGroup = null;
      this.editingCommentIndex = null;
    });
  }

  onSaveComments(modal: NgbModalRef): void {
    if (this.attributes && this.editingCommentIndex !== null && this.commentFormGroup) {
      const itemFormGroup = this.attributes.at(this.editingCommentIndex) as UntypedFormGroup | undefined;
      const newComments = this.commentFormGroup.controls['comments']?.value ?? '';
      if (itemFormGroup) {
        if (itemFormGroup.controls['comments']) {
          itemFormGroup.controls['comments'].setValue(newComments);
        } else {
          itemFormGroup.addControl('comments', new FormControlWithAttribute(newComments));
        }
        this.formGroup?.markAsDirty();
        this.onChange(this.attributes.value);
      }
    }
    modal.close();
    this.loadPage(this.pageNumber);
    this.cdr.detectChanges();
  }

  onDeleteItem(index: number, event: Event): void {
    event.stopPropagation();
    if (!this.isEditable || !this.attributes || index < 0 || index >= this.attributes.length) {
      return;
    }
    this.attributes.removeAt(index);
    this.formGroup?.markAsDirty();
    this.onChange(this.attributes.value);
    const targetPage = Math.min(this.pageNumber, this.totalPages);
    this.loadPage(targetPage);
    this.cdr.detectChanges();
  }

  // ControlValueAccessor implementation
  onChange: any = () => {};
  onTouch: any = () => {};

  registerOnChange(fn: any): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: any): void {
    this.onTouch = fn;
  }

  setDisabledState(isDisabled: boolean): void {}

  writeValue(obj: any[]): void {
    if (Array.isArray(obj) && this.attributes) {
      this.attributes.clear();
      obj.forEach(itemData => {
        if (this.mode && this.metaEntityName) {
          const formGroup = this.formGroupService.createFormGroup(
            this.mode,
            this.metaEntityName,
            this.metaPageMap,
            this.metaEntityMap,
            itemData
          );
          this.attributes?.push(formGroup);
        }
      });
      this.loadPage(1);
    } else if (!obj && this.attributes) {
      this.attributes.clear();
      this.loadPage(1);
    } else if (this.cell?.dataProvider) {
      this.loadPage(1);
    }
  }
}

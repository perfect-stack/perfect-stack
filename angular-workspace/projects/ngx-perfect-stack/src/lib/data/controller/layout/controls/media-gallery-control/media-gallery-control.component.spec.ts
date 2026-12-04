import '@angular/localize/init';
import { Component, Input } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GalleryItem, MediaGalleryControlComponent } from './media-gallery-control.component';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { STACK_CONFIG } from '../../../../../ngx-perfect-stack-config';
import { MetaEntityService } from '../../../../../meta/entity/meta-entity-service/meta-entity.service';
import { MetaPageService } from '../../../../../meta/page/meta-page-service/meta-page.service';
import { FormService } from '../../../../data-edit/form-service/form.service';
import { FormGroupService } from '../../../../data-edit/form-service/form-group.service';
import { DefaultMediaDataProvider } from '../default-media-data-provider.service';
import { MediaDataProvider, MediaPageQuery } from '../media-data-provider';
import { of, Subject } from 'rxjs';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { NgbPaginationModule, NgbPopoverModule } from '@ng-bootstrap/ng-bootstrap';

@Component({
  selector: 'lib-test-media-card-footer',
  template: `<div class="test-footer-content">{{ item?.id }} - {{ mode }}</div>`,
  standalone: true,
})
class TestCardFooterComponent {
  @Input() item?: GalleryItem;
  @Input() mode?: string | null;
}

class MockCustomMediaProvider implements MediaDataProvider {
  lastQuery: MediaPageQuery | null = null;
  loadCount = 0;
  filterChanges$ = new Subject<any>();

  loadMedia(ctx: any, cell: any, query: MediaPageQuery, formGroup: any) {
    this.lastQuery = query;
    this.loadCount++;
    return of({
      totalCount: 15,
      items: [
        { id: 'item-1', url: 'https://example.com/img1.jpg', comments: 'Custom img 1' },
        { id: 'item-2', url: 'https://example.com/img2.jpg', comments: 'Custom img 2' },
      ],
    });
  }

  resolveUrl(item: any) {
    return of(item.url);
  }
}

describe('MediaGalleryControlComponent', () => {
  let component: MediaGalleryControlComponent;
  let fixture: ComponentFixture<MediaGalleryControlComponent>;
  let mockCustomProvider: MockCustomMediaProvider;

  beforeEach(async () => {
    mockCustomProvider = new MockCustomMediaProvider();

    await TestBed.configureTestingModule({
      declarations: [MediaGalleryControlComponent],
      imports: [NgbPaginationModule, NgbPopoverModule, TestCardFooterComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DefaultMediaDataProvider,
        { provide: STACK_CONFIG, useValue: { apiUrl: 'http://test' } },
        { provide: MetaEntityService, useValue: { metaEntityMap$: of(new Map()) } },
        { provide: MetaPageService, useValue: { metaPageMap$: of(new Map()) } },
        { provide: FormService, useValue: {} },
        { provide: FormGroupService, useValue: {} },
        { provide: 'CustomTestMediaProvider', useValue: mockCustomProvider },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MediaGalleryControlComponent);
    component = fixture.componentInstance;
  });

  it('should fall back to DefaultMediaDataProvider when cell.dataProvider is not set', () => {
    component.cell = {
      width: '12',
      height: '4',
      media_cols: '2',
      media_rows: '2',
      attribute: { name: 'media_files' } as any,
    };
    component.formGroup = new FormGroup({
      media_files: new FormArray([
        new FormGroup({
          id: new FormControl('1'),
          path: new FormControl('path1.jpg'),
        }),
      ]),
    });

    component.loadPage(1);

    expect(component.totalItems).toBe(1);
    expect(component.pageItems.length).toBe(1);
    expect(component.pageItems[0].path).toBe('path1.jpg');
  });

  it('should use custom MediaDataProvider when cell.dataProvider is specified', () => {
    component.cell = {
      width: '12',
      height: '4',
      media_cols: '3',
      media_rows: '2',
      dataProvider: 'CustomTestMediaProvider',
    };

    component.loadPage(1);

    expect(mockCustomProvider.lastQuery).toEqual({ pageNumber: 1, pageSize: 6 });
    expect(component.totalItems).toBe(15);
    expect(component.pageItems.length).toBe(2);
    expect(component.pageItems[0].id).toBe('item-1');
    expect(component.pageItems[0].comments).toBe('Custom img 1');
    expect(component.pageItems[0].imageSrc).toBe('https://example.com/img1.jpg');
  });

  it('should request correct page when loadPage is called', () => {
    component.cell = {
      width: '12',
      height: '4',
      media_cols: '2',
      media_rows: '2',
      dataProvider: 'CustomTestMediaProvider',
    };

    component.loadPage(3);

    expect(mockCustomProvider.lastQuery).toEqual({ pageNumber: 3, pageSize: 4 });
  });

  it('should reset to page 1 and reload media when provider.filterChanges$ emits for matching ctx or null', () => {
    const activeCtx = { id: 'ev-1' } as any;
    const otherCtx = { id: 'ev-2' } as any;
    component.ctx = activeCtx;
    component.cell = {
      width: '12',
      height: '4',
      media_cols: '2',
      media_rows: '2',
      dataProvider: 'CustomTestMediaProvider',
    };

    fixture.detectChanges();
    const initialLoadCount = mockCustomProvider.loadCount;

    component.loadPage(2);
    expect(component.pageNumber).toBe(2);
    expect(mockCustomProvider.lastQuery).toEqual({ pageNumber: 2, pageSize: 4 });
    const countAtPage2 = mockCustomProvider.loadCount;
    expect(countAtPage2).toBe(initialLoadCount + 1);

    // Different FormContext should be ignored
    mockCustomProvider.filterChanges$.next(otherCtx);
    expect(component.pageNumber).toBe(2);
    expect(mockCustomProvider.loadCount).toBe(countAtPage2);

    // Matching FormContext resets to page 1 and reloads
    mockCustomProvider.filterChanges$.next(activeCtx);
    expect(component.pageNumber).toBe(1);
    expect(mockCustomProvider.lastQuery).toEqual({ pageNumber: 1, pageSize: 4 });
    expect(mockCustomProvider.loadCount).toBe(countAtPage2 + 1);

    // Null emission (wildcard) also resets to page 1 and reloads
    component.loadPage(3);
    mockCustomProvider.filterChanges$.next(null);
    expect(component.pageNumber).toBe(1);
    expect(mockCustomProvider.lastQuery).toEqual({ pageNumber: 1, pageSize: 4 });
  });

  it('should render custom cardFooterComponent when supplied on cell.componentData', () => {
    component.mode = 'view';
    component.cell = {
      width: '12',
      height: '4',
      media_cols: '2',
      media_rows: '2',
      dataProvider: 'CustomTestMediaProvider',
      componentData: {
        cardFooterComponent: TestCardFooterComponent,
      } as any,
    };

    fixture.detectChanges();

    const footers = fixture.nativeElement.querySelectorAll('.test-footer-content');
    expect(footers.length).toBe(2);
    expect(footers[0].textContent).toContain('item-1 - view');
    expect(footers[1].textContent).toContain('item-2 - view');
  });

  it('should render blacked-out human_redacted card and pending_identification card without calling resolveUrl or opening lightbox', () => {
    const resolveSpy = jasmine.createSpy('resolveUrl').and.returnValue(of('https://should-not-be-used.jpg'));
    const statusProvider: MediaDataProvider = {
      loadMedia: () =>
        of({
          totalCount: 3,
          items: [
            {
              id: 'm-human',
              path: 'ev-1/m-human.jpg',
              status: 'human_redacted',
              statusMessage: 'Human sightings are redacted',
            },
            {
              id: 'm-pending',
              path: 'ev-1/m-pending.jpg',
              status: 'pending_identification',
              statusMessage: 'Identification pending',
            },
            {
              id: 'm-ok',
              url: 'https://example.com/kiwi.jpg',
              status: 'available',
            },
          ],
        }),
      resolveUrl: resolveSpy,
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      declarations: [MediaGalleryControlComponent],
      imports: [NgbPaginationModule, NgbPopoverModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DefaultMediaDataProvider,
        { provide: STACK_CONFIG, useValue: { apiUrl: 'http://test' } },
        { provide: MetaEntityService, useValue: { metaEntityMap$: of(new Map()) } },
        { provide: MetaPageService, useValue: { metaPageMap$: of(new Map()) } },
        { provide: FormService, useValue: {} },
        { provide: FormGroupService, useValue: {} },
        { provide: 'StatusTestMediaProvider', useValue: statusProvider },
      ],
    });

    const localFixture = TestBed.createComponent(MediaGalleryControlComponent);
    const localComponent = localFixture.componentInstance;
    localComponent.mode = 'view';
    localComponent.cell = {
      width: '12',
      height: '4',
      media_cols: '3',
      media_rows: '1',
      dataProvider: 'StatusTestMediaProvider',
    };
    localFixture.detectChanges();

    expect(resolveSpy).toHaveBeenCalledTimes(1);
    expect(resolveSpy.calls.mostRecent().args[0].id).toBe('m-ok');

    const redactedOverlay = localFixture.nativeElement.querySelector('[data-testid="gallery-item-redacted-0"]');
    expect(redactedOverlay).not.toBeNull();
    expect(redactedOverlay.textContent).toContain('Human sightings are redacted');
    expect(redactedOverlay.closest('.image-wrapper')?.classList.contains('is-human-redacted')).toBe(true);
    expect(redactedOverlay.closest('.image-wrapper')?.classList.contains('is-clickable')).toBe(false);

    const pendingOverlay = localFixture.nativeElement.querySelector('[data-testid="gallery-item-pending-1"]');
    expect(pendingOverlay).not.toBeNull();
    expect(pendingOverlay.textContent).toContain('Identification pending');
    expect(pendingOverlay.closest('.image-wrapper')?.classList.contains('is-pending-identification')).toBe(true);
    expect(pendingOverlay.closest('.image-wrapper')?.classList.contains('is-clickable')).toBe(false);

    const images = localFixture.nativeElement.querySelectorAll('img.gallery-image');
    expect(images.length).toBe(1);

    localComponent.openLightbox(localComponent.pageItems[0]);
    expect(localComponent.activeLightboxItem).toBeNull();
    localComponent.openLightbox(localComponent.pageItems[1]);
    expect(localComponent.activeLightboxItem).toBeNull();
  });

  it('should render link-styled Add Media triggers with add_circle icon in compact empty, placeholder, and populated states', () => {
    const emptyMediaGroup = () =>
      new FormGroup({
        media: new FormArray([]),
      });

    // 1. Compact empty in edit mode (hideWhenEmpty: true)
    component.mode = 'edit';
    component.cell = {
      width: '12',
      height: '1',
      hideWhenEmpty: true,
      attribute: { name: 'media', relationshipTarget: 'Media' } as any,
    };
    component.formGroup = emptyMediaGroup();
    fixture.detectChanges();

    let addBtn = fixture.nativeElement.querySelector('[data-testid="gallery-add-media-btn"]') as HTMLElement | null;
    expect(addBtn).not.toBeNull();
    expect(addBtn!.tagName).toBe('A');
    expect(addBtn!.classList).toContain('text-primary');
    expect(addBtn!.textContent).toContain('add_circle');
    expect(addBtn!.textContent).toContain('Add Media');

    // 2. Default empty placeholder in edit mode (hideWhenEmpty: false)
    component.cell = {
      width: '12',
      height: '1',
      hideWhenEmpty: false,
      attribute: { name: 'media', relationshipTarget: 'Media' } as any,
    };
    component.ngOnChanges({
      cell: { previousValue: null, currentValue: component.cell, firstChange: false, isFirstChange: () => false },
    });
    fixture.detectChanges();

    addBtn = fixture.nativeElement.querySelector('[data-testid="gallery-add-media-btn"]') as HTMLElement | null;
    expect(addBtn).not.toBeNull();
    expect(addBtn!.tagName).toBe('A');
    expect(addBtn!.classList).toContain('text-primary');
    expect(addBtn!.textContent).toContain('add_circle');

    // 3. Populated gallery toolbar in edit mode
    component.formGroup = new FormGroup({
      media: new FormArray([
        new FormGroup({
          id: new FormControl('m-1'),
          path: new FormControl('ev-1/m-1.jpg'),
        }),
      ]),
    });
    component.ngOnChanges({
      formGroup: { previousValue: null, currentValue: component.formGroup, firstChange: false, isFirstChange: () => false },
    });
    fixture.detectChanges();

    addBtn = fixture.nativeElement.querySelector('.gallery-toolbar [data-testid="gallery-add-media-btn"]') as HTMLElement | null;
    expect(addBtn).not.toBeNull();
    expect(addBtn!.tagName).toBe('A');
    expect(addBtn!.classList).toContain('text-primary');
    expect(addBtn!.textContent).toContain('add_circle');
    expect(addBtn!.textContent).toContain('Add Media');
  });
});

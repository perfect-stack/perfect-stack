import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { of } from 'rxjs';
import { AuthorizationService } from '../../authentication/authorization.service';
import { MetaEntity } from '../../domain/meta.entity';
import { MetaEntityService } from '../../meta/entity/meta-entity-service/meta-entity.service';
import { PermissionCheckComponent } from '../../meta/role/permission-check/permission-check.component';
import { DataService } from '../data-service/data.service';
import { DataSearchEditComponent } from './data-search-edit.component';
import { RowViewComponent } from './row-view/row-view.component';

describe('DataSearchEditComponent', () => {
  let fixture: ComponentFixture<DataSearchEditComponent>;
  let mockAuthService: jasmine.SpyObj<AuthorizationService>;

  const datasetMetaEntity = {
    name: 'Dataset',
    pluralName: 'Datasets',
    attributes: [],
  } as unknown as MetaEntity;

  beforeEach(async () => {
    mockAuthService = jasmine.createSpyObj<AuthorizationService>('AuthorizationService', ['checkPermission']);
    mockAuthService.checkPermission.and.returnValue(true);

    const mockDataService = jasmine.createSpyObj<DataService>('DataService', [
      'findByCriteria',
      'updateSortIndex',
      'destroy',
    ]);
    mockDataService.findByCriteria.and.returnValue(
      of({
        totalCount: 1,
        resultList: [
          {
            id: 'd-1',
            name: 'CARMON Birds',
            description: 'Standardized bird monitoring across CARMON.',
            start_date: null,
            end_date: null,
            sort_index: 0,
          },
        ],
      } as any),
    );

    const mockMetaEntityService = jasmine.createSpyObj<MetaEntityService>('MetaEntityService', [], {
      metaEntityMap$: of(new Map([['Dataset', datasetMetaEntity]])),
    });

    await TestBed.configureTestingModule({
      declarations: [DataSearchEditComponent, RowViewComponent, PermissionCheckComponent],
      providers: [
        {
          provide: ActivatedRoute,
          useValue: { paramMap: of(convertToParamMap({ metaName: 'Dataset' })) },
        },
        {
          provide: Router,
          useValue: jasmine.createSpyObj<Router>('Router', ['navigate']),
        },
        { provide: MetaEntityService, useValue: mockMetaEntityService },
        { provide: NgbModal, useValue: jasmine.createSpyObj<NgbModal>('NgbModal', ['open']) },
        { provide: DataService, useValue: mockDataService },
        { provide: AuthorizationService, useValue: mockAuthService },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(DataSearchEditComponent);
    fixture.detectChanges();
  });

  it('should render all table headers as direct th children of thead tr so Actions aligns with sibling headers', () => {
    const headerRow: HTMLTableRowElement | null = fixture.nativeElement.querySelector('thead tr');
    expect(headerRow).toBeTruthy();

    const directChildren = Array.from(headerRow!.children);
    expect(directChildren.map((el) => el.tagName)).toEqual(['TH', 'TH', 'TH', 'TH', 'TH']);
    expect(directChildren.map((el) => el.textContent?.trim())).toEqual([
      'Name',
      'Description',
      'Start date',
      'End date',
      'Actions',
    ]);

    const rects = directChildren.map((el) => el.getBoundingClientRect());
    const expectedTop = rects[0].top;
    const expectedBottom = rects[0].bottom;
    for (const rect of rects) {
      expect(Math.abs(rect.top - expectedTop)).toBeLessThanOrEqual(1);
      expect(Math.abs(rect.bottom - expectedBottom)).toBeLessThanOrEqual(1);
    }
  });

  it('should keep the fifth th direct child when edit permission is denied', () => {
    mockAuthService.checkPermission.and.returnValue(false);

    fixture = TestBed.createComponent(DataSearchEditComponent);
    fixture.detectChanges();

    const headerRow: HTMLTableRowElement | null = fixture.nativeElement.querySelector('thead tr');
    const directChildren = Array.from(headerRow!.children);
    expect(directChildren.map((el) => el.tagName)).toEqual(['TH', 'TH', 'TH', 'TH', 'TH']);
    expect(directChildren[4].textContent?.trim()).toBe('');
  });

  it('should render action buttons inside a nowrap td with inline-flex alignment', () => {
    const actionCell: HTMLTableCellElement | null = fixture.nativeElement.querySelector('tbody tr td:last-child');
    expect(actionCell).toBeTruthy();
    expect(actionCell!.classList.contains('text-nowrap')).toBeTrue();
    expect(actionCell!.querySelector('.d-inline-flex.align-items-center')).toBeTruthy();
  });
});

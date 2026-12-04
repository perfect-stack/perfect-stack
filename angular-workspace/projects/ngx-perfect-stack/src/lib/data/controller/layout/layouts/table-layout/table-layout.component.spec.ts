import { ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { Router } from '@angular/router';
import { NO_ERRORS_SCHEMA, SimpleChange } from '@angular/core';
import { FormArray, FormControl, FormGroup } from '@angular/forms';
import { TableLayoutComponent } from './table-layout.component';
import { MetaEntityService } from '../../../../../meta/entity/meta-entity-service/meta-entity.service';
import { FormService } from '../../../../data-edit/form-service/form.service';
import { FormGroupService } from '../../../../data-edit/form-service/form-group.service';
import { DebugService } from '../../../../../utils/debug/debug.service';
import { EventService } from '../../../../../event/event.service';
import { Template, TemplateType } from '../../../../../domain/meta.page';
import { AttributeType, MetaEntity, VisibilityType } from '../../../../../domain/meta.entity';

describe('TableLayoutComponent', () => {
  let component: TableLayoutComponent;
  let fixture: ComponentFixture<TableLayoutComponent>;
  let mockFormService: jasmine.SpyObj<FormService>;
  let mockFormGroupService: jasmine.SpyObj<FormGroupService>;
  let mockEventService: jasmine.SpyObj<EventService>;

  beforeEach(async () => {
    const mockMetaEntity = {
      name: 'Item',
      pluralName: 'Items',
      attributes: [
        { name: 'common_name', label: 'Species', type: AttributeType.Text, visibility: VisibilityType.Visible },
      ],
    } as unknown as MetaEntity;

    const mockMetaEntityService = jasmine.createSpyObj<MetaEntityService>('MetaEntityService', [], {
      metaEntityMap$: of(new Map([['Item', mockMetaEntity]])),
    });
    const mockRouter = jasmine.createSpyObj<Router>('Router', ['navigateByUrl']);
    mockFormService = jasmine.createSpyObj<FormService>('FormService', ['toCellAttributeArray']);
    mockFormService.toCellAttributeArray.and.returnValue([[
      { width: '6', height: '1', attributeName: 'common_name', attribute: mockMetaEntity.attributes[0] } as any,
    ]]);
    mockFormGroupService = jasmine.createSpyObj<FormGroupService>('FormGroupService', ['createFormGroup']);
    mockEventService = jasmine.createSpyObj<EventService>('EventService', ['dispatchOnAction']);

    await TestBed.configureTestingModule({
      declarations: [TableLayoutComponent],
      providers: [
        { provide: MetaEntityService, useValue: mockMetaEntityService },
        { provide: Router, useValue: mockRouter },
        { provide: FormService, useValue: mockFormService },
        { provide: FormGroupService, useValue: mockFormGroupService },
        { provide: DebugService, useValue: { ON: false } },
        { provide: EventService, useValue: mockEventService },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(TableLayoutComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('should generate unique row id suffixes without parent idSuffix', () => {
    const template: Template = {
      metaEntityName: 'Item',
      binding: 'items',
      type: TemplateType.table,
      templateHeading: '',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '',
    };
    component.template = template;
    expect(component.getRowIdSuffix(0)).toBe('items_0');
    expect(component.getRowIdSuffix(1)).toBe('items_1');
  });

  it('should generate nested row id suffixes with parent idSuffix', () => {
    const template: Template = {
      metaEntityName: 'Item',
      binding: 'items',
      type: TemplateType.table,
      templateHeading: '',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '',
    };
    component.template = template;
    component.idSuffix = 'parent_0';
    expect(component.getRowIdSuffix(0)).toBe('parent_0_items_0');
    expect(component.getRowIdSuffix(1)).toBe('parent_0_items_1');
  });

  it('should render view-only table with no Add or Delete controls when template.displayOnly is true in edit mode', () => {
    const template: Template = {
      metaEntityName: 'Item',
      binding: 'items',
      type: TemplateType.table,
      templateHeading: 'Observation Summary',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: 'No species observations recorded for this event',
      displayOnly: true,
    };

    const formArray = new FormArray([
      new FormGroup({ common_name: new FormControl('Kiwi') }),
    ]);
    component.template = template;
    component.mode = 'edit';
    component.relationshipProperty = 'items';
    component.formGroup = new FormGroup({ items: formArray });
    fixture.detectChanges();

    expect(component.effectiveMode).toBe('view');
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="btn-add-row"]')).toBeNull();
    expect(el.querySelector('[data-testid="btn-delete-row-0"]')).toBeNull();
    expect(el.querySelector('[data-testid="table-items"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="table-filter-bar"]')).toBeNull();
    expect(el.querySelector('[data-testid="table-select-all"]')).toBeNull();

    component.onAddRow();
    expect(mockFormGroupService.createFormGroup).not.toHaveBeenCalled();
    component.onDeleteRow(0);
    expect(formArray.length).toBe(1);
  });

  it('should show noItemsHtml when empty in edit mode if template.displayOnly is true', () => {
    const template: Template = {
      metaEntityName: 'Item',
      binding: 'items',
      type: TemplateType.table,
      templateHeading: 'Observation Summary',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '<div class="empty-msg">No species observations recorded for this event</div>',
      displayOnly: true,
    };

    component.template = template;
    component.mode = 'edit';
    component.relationshipProperty = 'items';
    component.formGroup = new FormGroup({ items: new FormArray([]) });
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="no-items-container"]')?.textContent).toContain(
      'No species observations recorded for this event',
    );
    expect(el.querySelector('[data-testid="btn-add-row"]')).toBeNull();
    expect(el.querySelector('[data-testid="table-items"]')).toBeNull();
  });

  it('should toggle multi-row selection, show filter chips, remove chips, reset filter, and dispatch EventService action', () => {
    const ctx = { metaPage: { name: 'Event.view_edit' } } as any;
    const template: Template = {
      metaEntityName: 'Item',
      binding: 'items',
      type: TemplateType.table,
      templateHeading: 'Identification Summary',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '',
      displayOnly: true,
      selectionMode: 'multiple',
      channel: 'observationSummaryFilter',
      filterLabelAttribute: 'common_name',
      filterEmptyText: 'Showing all images — select species below',
    };

    const formArray = new FormArray([
      new FormGroup({
        id: new FormControl('Kiwi::Apteryx mantelli'),
        common_name: new FormControl('Kiwi'),
        canonical_name: new FormControl('Apteryx mantelli'),
      }),
      new FormGroup({
        id: new FormControl('Human::Homo sapiens'),
        common_name: new FormControl('Human'),
        canonical_name: new FormControl('Homo sapiens'),
      }),
    ]);

    component.ctx = ctx;
    component.template = template;
    component.mode = 'view';
    component.relationshipProperty = 'items';
    component.formGroup = new FormGroup({ items: formArray });
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const filterBar = el.querySelector('[data-testid="table-filter-bar"]');
    const statusEl = el.querySelector('[data-testid="table-filter-status"]');
    const resetBtn = el.querySelector('[data-testid="table-filter-reset-btn"]') as HTMLButtonElement;
    const selectAllCheckbox = el.querySelector('[data-testid="table-select-all"]') as HTMLInputElement;

    expect(filterBar).not.toBeNull();
    expect(filterBar?.classList.contains('is-filtered')).toBe(false);
    expect(statusEl?.textContent).toContain('Showing all images — select species below');
    expect(resetBtn.disabled).toBe(true);
    expect(selectAllCheckbox.checked).toBe(false);

    // Toggle first row via row click
    const row0 = el.querySelector('[data-testid="table-row-0"]') as HTMLElement;
    row0.click();
    fixture.detectChanges();

    expect(row0.classList.contains('table-primary')).toBe(true);
    expect(el.querySelector('[data-testid="table-filter-bar"]')?.classList.contains('is-filtered')).toBe(true);
    expect(el.querySelector('[data-testid="table-filter-status"]')?.textContent).toContain('Filtered by (1):');
    expect(el.querySelector('[data-testid="table-filter-chip-0"]')?.textContent).toContain('Kiwi');
    expect(resetBtn.disabled).toBe(false);
    expect(component.someRowsSelected).toBe(true);
    expect(component.allRowsSelected).toBe(false);
    expect(mockEventService.dispatchOnAction).toHaveBeenCalledWith(
      'Event.view_edit',
      'observationSummaryFilter',
      ctx,
      'filterChange',
      {
        selectedKeys: ['Kiwi::Apteryx mantelli'],
        selectedRows: [{ id: 'Kiwi::Apteryx mantelli', common_name: 'Kiwi', canonical_name: 'Apteryx mantelli' }],
      },
    );

    // Toggle second row via checkbox
    const checkbox1 = el.querySelector('[data-testid="table-row-checkbox-1"]') as HTMLInputElement;
    checkbox1.click();
    fixture.detectChanges();

    expect(component.selectedRowCount).toBe(2);
    expect(component.allRowsSelected).toBe(true);
    expect(el.querySelector('[data-testid="table-filter-status"]')?.textContent).toContain('Filtered by (2):');
    expect(el.querySelector('[data-testid="table-filter-chip-1"]')?.textContent).toContain('Human');

    // Remove first chip directly from filter bar
    const removeChip0 = el.querySelector('[data-testid="table-filter-chip-remove-0"]') as HTMLButtonElement;
    removeChip0.click();
    fixture.detectChanges();

    expect(component.selectedRowCount).toBe(1);
    expect(el.querySelector('[data-testid="table-filter-chip-0"]')?.textContent).toContain('Human');

    // Reset filter button clears all remaining selections
    resetBtn.click();
    fixture.detectChanges();

    expect(component.selectedRowCount).toBe(0);
    expect(component.hasSelection).toBe(false);
    expect(resetBtn.disabled).toBe(true);
    expect(el.querySelector('[data-testid="table-filter-status"]')?.textContent).toContain(
      'Showing all images — select species below',
    );
    expect(mockEventService.dispatchOnAction.calls.mostRecent().args).toEqual([
      'Event.view_edit',
      'observationSummaryFilter',
      ctx,
      'filterChange',
      { selectedRows: [], selectedKeys: [] },
    ]);

    // Select all then deselect all via header checkbox
    selectAllCheckbox.click();
    fixture.detectChanges();
    expect(component.selectedRowCount).toBe(2);
    expect(component.allRowsSelected).toBe(true);

    selectAllCheckbox.click();
    fixture.detectChanges();
    expect(component.selectedRowCount).toBe(0);
    expect(component.hasSelection).toBe(false);
  });

  it('should clear selection when ctx input changes', () => {
    const ctx1 = { metaPage: { name: 'Event.view_edit' }, id: 'ev-1' } as any;
    const ctx2 = { metaPage: { name: 'Event.view_edit' }, id: 'ev-2' } as any;
    component.ctx = ctx1;
    component.template = {
      metaEntityName: 'Item',
      binding: 'items',
      type: TemplateType.table,
      templateHeading: 'Identification Summary',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '',
      selectionMode: 'multiple',
    };
    component.relationshipProperty = 'items';
    component.formGroup = new FormGroup({
      items: new FormArray([
        new FormGroup({ id: new FormControl('Kiwi::Apteryx mantelli'), common_name: new FormControl('Kiwi') }),
      ]),
    });
    fixture.detectChanges();

    component.toggleRowSelection(0);
    expect(component.selectedRowCount).toBe(1);

    component.ctx = ctx2;
    component.ngOnChanges({ ctx: new SimpleChange(ctx1, ctx2, false) });
    expect(component.selectedRowCount).toBe(0);
  });

  it('should preserve matching selection across synchronous FormArray remove/repopulate mutations', async () => {
    const ctx = { metaPage: { name: 'Event.view_edit' } } as any;
    const formArray = new FormArray([
      new FormGroup({ id: new FormControl('Kiwi::Apteryx mantelli'), common_name: new FormControl('Kiwi') }),
      new FormGroup({ id: new FormControl('Human::Homo sapiens'), common_name: new FormControl('Human') }),
    ]);
    component.ctx = ctx;
    component.template = {
      metaEntityName: 'Item',
      binding: 'items',
      type: TemplateType.table,
      templateHeading: 'Identification Summary',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '',
      selectionMode: 'multiple',
      channel: 'observationSummaryFilter',
    };
    component.relationshipProperty = 'items';
    component.formGroup = new FormGroup({ items: formArray });
    fixture.detectChanges();

    component.toggleRowSelection(0);
    expect(component.selectedRowCount).toBe(1);
    mockEventService.dispatchOnAction.calls.reset();

    // Simulate SearchControllerService updating the FormArray synchronously
    for (let i = formArray.length - 1; i >= 0; i--) {
      formArray.removeAt(i);
    }
    formArray.push(new FormGroup({ id: new FormControl<string | null>(null), common_name: new FormControl<string | null>(null) }));
    formArray.push(new FormGroup({ id: new FormControl<string | null>(null), common_name: new FormControl<string | null>(null) }));
    formArray.patchValue([
      { id: 'Kiwi::Apteryx mantelli', common_name: 'Kiwi' },
      { id: 'Human::Homo sapiens', common_name: 'Human' },
    ]);

    await Promise.resolve();
    expect(component.selectedRowCount).toBe(1);
    expect(component.isRowSelected(0)).toBe(true);
    expect(mockEventService.dispatchOnAction).not.toHaveBeenCalled();
  });
});

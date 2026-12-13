import '@angular/localize/init';
import { Component, Input, NO_ERRORS_SCHEMA } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ReactiveFormsModule, UntypedFormArray, UntypedFormControl, UntypedFormGroup } from '@angular/forms';
import { NgbPaginationModule, NgbPopoverModule } from '@ng-bootstrap/ng-bootstrap';
import { of } from 'rxjs';
import { FormLayoutComponent } from './form-layout.component';
import { DebugService } from '../../../../../utils/debug/debug.service';
import { MetaEntityService } from '../../../../../meta/entity/meta-entity-service/meta-entity.service';
import { MetaPageService } from '../../../../../meta/page/meta-page-service/meta-page.service';
import { CellAttribute } from '../../../../../meta/page/meta-page-service/meta-page.service';
import { FormContext, FormService } from '../../../../data-edit/form-service/form.service';
import { FormGroupService } from '../../../../data-edit/form-service/form-group.service';
import { ComponentType, Template, TemplateType, ToolType } from '../../../../../domain/meta.page';
import { AttributeType, MetaEntity } from '../../../../../domain/meta.entity';
import { CellComponent } from '../../cell/cell.component';
import { OneToManyControlComponent } from '../../controls/one-to-many-control/one-to-many-control.component';
import { LAYOUT_COMPONENT, LayoutOutletComponent } from '../../layout-outlet/layout-outlet.component';
import { LayoutComponent } from '../../layout.component';
import { FormListLayoutComponent } from '../form-list-layout/form-list-layout.component';
import { MediaGalleryControlComponent } from '../../controls/media-gallery-control/media-gallery-control.component';
import { DefaultMediaDataProvider } from '../../controls/default-media-data-provider.service';
import { STACK_CONFIG } from '../../../../../ngx-perfect-stack-config';

describe('FormLayoutComponent', () => {
  let component: FormLayoutComponent;
  let fixture: ComponentFixture<FormLayoutComponent>;
  let mockFormService: jasmine.SpyObj<FormService>;
  let mockCells: CellAttribute[][];

  const occurrenceEntity: MetaEntity = {
    name: 'Occurrence',
    pluralName: 'Occurrences',
    type: undefined as any,
    icon: '',
    rootNode: false,
    treeNode: false,
    timestamps: false,
    cacheExpiryInSecs: 0,
    attributes: [],
    permanentDelete: false,
  };

  const activityEntity: MetaEntity = {
    name: 'Activity',
    pluralName: 'Activities',
    type: undefined as any,
    icon: '',
    rootNode: false,
    treeNode: false,
    timestamps: false,
    cacheExpiryInSecs: 0,
    attributes: [],
    permanentDelete: false,
  };

  beforeEach(async () => {
    mockCells = [];
    mockFormService = jasmine.createSpyObj<FormService>('FormService', ['toCellAttributeArray']);
    mockFormService.toCellAttributeArray.and.callFake((tmpl) =>
      tmpl?.metaEntityName === 'Occurrence' ? mockCells : []
    );

    await TestBed.configureTestingModule({
      declarations: [
        FormLayoutComponent,
        CellComponent,
        OneToManyControlComponent,
        LayoutOutletComponent,
        LayoutComponent,
        FormListLayoutComponent,
        MediaGalleryControlComponent,
      ],
      imports: [ReactiveFormsModule, NgbPaginationModule, NgbPopoverModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DefaultMediaDataProvider,
        { provide: STACK_CONFIG, useValue: { apiUrl: 'http://test' } },
        { provide: DebugService, useValue: { ON: false } },
        {
          provide: MetaEntityService,
          useValue: {
            metaEntityMap$: of(
              new Map<string, MetaEntity>([
                ['Occurrence', occurrenceEntity],
                ['Activity', activityEntity],
              ])
            ),
          },
        },
        { provide: MetaPageService, useValue: { metaPageMap$: of(new Map()) } },
        { provide: FormService, useValue: mockFormService },
        { provide: FormGroupService, useValue: { createFormGroup: () => new UntypedFormGroup({}) } },
        { provide: LAYOUT_COMPONENT, useValue: LayoutComponent },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(FormLayoutComponent);
    component = fixture.componentInstance;
  });

  it('should detect rows pairing formList and MediaGallery as inline action rows', () => {
    const inlineRow: CellAttribute[] = [
      {
        width: '6',
        height: '1',
        attributeName: 'activities',
        hideLabel: true,
        template: { type: TemplateType.formList, binding: 'activities', metaEntityName: 'Activity' } as Template,
        attribute: { name: 'activities', type: AttributeType.OneToMany } as any,
      },
      {
        width: '6',
        height: '1',
        attributeName: 'media',
        hideLabel: true,
        hideWhenEmpty: true,
        component: ComponentType.MediaGallery,
        attribute: { name: 'media', type: AttributeType.ManyToMany } as any,
      },
    ];
    const regularRow: CellAttribute[] = [
      {
        width: '6',
        height: '1',
        attributeName: 'record_number',
        attribute: { name: 'record_number', type: AttributeType.Text } as any,
      },
      {
        width: '6',
        height: '1',
        attributeName: 'occurrence_name',
        attribute: { name: 'occurrence_name', type: AttributeType.Text } as any,
      },
    ];

    expect(component.isInlineActionsRow(inlineRow)).toBeTrue();
    expect(component.isInlineActionsRow(regularRow)).toBeFalse();
    expect(component.isInlineActionsRow([{ width: '6', height: '1', options: 'inlineActions' }, { width: '6', height: '1' }])).toBeTrue();
  });

  it('should keep Add Activity and Add Media on the same horizontal row before and after adding an activity', () => {
    const activitiesTemplate: Template = {
      binding: 'activities',
      templateHeading: '',
      type: TemplateType.formList,
      metaEntityName: 'Activity',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '',
    };

    const pairedCells: CellAttribute[] = [
      {
        width: '6',
        height: '1',
        attributeName: 'activities',
        hideLabel: true,
        template: activitiesTemplate,
        attribute: {
          name: 'activities',
          type: AttributeType.OneToMany,
          relationshipTarget: 'Activity',
        } as any,
      },
      {
        width: '6',
        height: '1',
        attributeName: 'media',
        hideLabel: true,
        hideWhenEmpty: true,
        component: ComponentType.MediaGallery,
        attribute: {
          name: 'media',
          type: AttributeType.ManyToMany,
          relationshipTarget: 'Media',
        } as any,
      },
    ];

    mockCells = [pairedCells];

    const activitiesArray = new UntypedFormArray([]);
    const mediaArray = new UntypedFormArray([]);
    const formGroup = new UntypedFormGroup({
      activities: activitiesArray,
      media: mediaArray,
    });

    const ctx = {
      mode: 'edit',
      metaEntityMap: new Map<string, MetaEntity>([
        ['Occurrence', occurrenceEntity],
        ['Activity', activityEntity],
      ]),
      metaPageMap: new Map(),
      formMap: new Map(),
    } as unknown as FormContext;

    const hostEl = fixture.nativeElement as HTMLElement;
    hostEl.style.display = 'block';
    hostEl.style.width = '800px';
    document.body.appendChild(hostEl);

    try {
      fixture.componentRef.setInput('mode', 'edit');
      fixture.componentRef.setInput('ctx', ctx);
      fixture.componentRef.setInput('metaEntity', occurrenceEntity);
      fixture.componentRef.setInput('template', {
        metaEntityName: 'Occurrence',
        binding: 'occurrences',
        type: TemplateType.formList,
        cells: [],
      } as unknown as Template);
      fixture.componentRef.setInput('formGroup', formGroup);
      fixture.detectChanges();

      // State 1: 0 activities, 0 media -> empty box is full width above, actions sit on the same row
      const emptyBox = hostEl.querySelector('.form-list-empty') as HTMLElement | null;
      const addActivity = hostEl.querySelector('[data-testid="btn-add-row"]') as HTMLElement | null;
      const addMedia = hostEl.querySelector('[data-testid="gallery-add-media-btn"]') as HTMLElement | null;

      expect(emptyBox).not.toBeNull();
      expect(addActivity).not.toBeNull();
      expect(addMedia).not.toBeNull();

      const emptyRect = emptyBox!.getBoundingClientRect();
      const actRectEmpty = addActivity!.getBoundingClientRect();
      const mediaRectEmpty = addMedia!.getBoundingClientRect();
      expect(emptyRect.width).toBeGreaterThan(700);
      expect(Math.abs(actRectEmpty.top - mediaRectEmpty.top)).toBeLessThan(5);
      expect(mediaRectEmpty.left).toBeGreaterThan(actRectEmpty.left);
      expect(actRectEmpty.top).toBeGreaterThan(emptyRect.bottom - 1);

      // State 2: add an activity -> card spans full width above, Add Activity & Add Media STILL share the same row
      activitiesArray.push(new UntypedFormGroup({ activity_template_name: new UntypedFormControl('Survey') }));
      fixture.detectChanges();

      const card = hostEl.querySelector('.form-list-card') as HTMLElement | null;
      const addActivityAfter = hostEl.querySelector('[data-testid="btn-add-row"]') as HTMLElement | null;
      const addMediaAfter = hostEl.querySelector('[data-testid="gallery-add-media-btn"]') as HTMLElement | null;

      expect(card).not.toBeNull();
      expect(addActivityAfter).not.toBeNull();
      expect(addMediaAfter).not.toBeNull();

      const cardRect = card!.getBoundingClientRect();
      const actRectPopulated = addActivityAfter!.getBoundingClientRect();
      const mediaRectPopulated = addMediaAfter!.getBoundingClientRect();
      expect(cardRect.width).toBeGreaterThan(700);
      expect(Math.abs(actRectPopulated.top - mediaRectPopulated.top)).toBeLessThan(5);
      expect(mediaRectPopulated.left).toBeGreaterThan(actRectPopulated.left);
      expect(actRectPopulated.top).toBeGreaterThan(cardRect.bottom - 1);

      // State 3: view mode with empty media hides media cell while keeping activities full width
      fixture.componentRef.setInput('mode', 'view');
      fixture.detectChanges();

      const inlineCellsView = hostEl.querySelectorAll('.inline-actions-flow > .inline-actions-cell');
      expect(inlineCellsView.length).toBe(1);
    } finally {
      hostEl.remove();
    }
  });

  it('should keep Add Activity and Add Media on the same row when LAYOUT_COMPONENT wraps lib-layout', async () => {
    @Component({
      selector: 'lib-test-wrapped-layout',
      standalone: false,
      template: `
        <lib-layout
          [mode]="mode"
          [template]="template"
          [formGroup]="formGroup"
          [relationshipProperty]="relationshipProperty"
          [metaEntity]="metaEntity"
          [ctx]="ctx"
          [showTemplateHeadings]="showTemplateHeadings"
          [idSuffix]="idSuffix">
        </lib-layout>
      `,
    })
    class TestWrappedLayoutComponent {
      @Input() mode: string | null = null;
      @Input() template: Template | null = null;
      @Input() formGroup: UntypedFormGroup | null = null;
      @Input() relationshipProperty: string | null = null;
      @Input() metaEntity: MetaEntity | null = null;
      @Input() ctx: FormContext | null = null;
      @Input() showTemplateHeadings = true;
      @Input() idSuffix?: string | null = null;
    }

    TestBed.resetTestingModule();
    await TestBed.configureTestingModule({
      declarations: [
        FormLayoutComponent,
        CellComponent,
        OneToManyControlComponent,
        LayoutOutletComponent,
        LayoutComponent,
        TestWrappedLayoutComponent,
        FormListLayoutComponent,
        MediaGalleryControlComponent,
      ],
      imports: [ReactiveFormsModule, NgbPaginationModule, NgbPopoverModule],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        DefaultMediaDataProvider,
        { provide: STACK_CONFIG, useValue: { apiUrl: 'http://test' } },
        { provide: DebugService, useValue: { ON: false } },
        {
          provide: MetaEntityService,
          useValue: {
            metaEntityMap$: of(
              new Map<string, MetaEntity>([
                ['Occurrence', occurrenceEntity],
                ['Activity', activityEntity],
              ])
            ),
          },
        },
        { provide: MetaPageService, useValue: { metaPageMap$: of(new Map()) } },
        { provide: FormService, useValue: mockFormService },
        { provide: FormGroupService, useValue: { createFormGroup: () => new UntypedFormGroup({}) } },
        { provide: LAYOUT_COMPONENT, useValue: TestWrappedLayoutComponent },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    const activitiesTemplate: Template = {
      binding: 'activities',
      templateHeading: '',
      type: TemplateType.formList,
      metaEntityName: 'Activity',
      cells: [],
      locations: {},
      styles: '',
      orderByName: '',
      orderByDir: '',
      noItemsHtml: '',
    };

    mockCells = [[
      {
        width: '6',
        height: '1',
        attributeName: 'activities',
        hideLabel: true,
        template: activitiesTemplate,
        attribute: {
          name: 'activities',
          type: AttributeType.OneToMany,
          relationshipTarget: 'Activity',
        } as any,
      },
      {
        width: '6',
        height: '1',
        attributeName: 'media',
        hideLabel: true,
        hideWhenEmpty: true,
        component: ComponentType.MediaGallery,
        attribute: {
          name: 'media',
          type: AttributeType.ManyToMany,
          relationshipTarget: 'Media',
        } as any,
      },
    ]];

    const activitiesArray = new UntypedFormArray([]);
    const mediaArray = new UntypedFormArray([]);
    const formGroup = new UntypedFormGroup({
      activities: activitiesArray,
      media: mediaArray,
    });

    const ctx = {
      mode: 'edit',
      metaEntityMap: new Map<string, MetaEntity>([
        ['Occurrence', occurrenceEntity],
        ['Activity', activityEntity],
      ]),
      metaPageMap: new Map(),
      formMap: new Map(),
    } as unknown as FormContext;

    const wrappedFixture = TestBed.createComponent(FormLayoutComponent);
    const hostEl = wrappedFixture.nativeElement as HTMLElement;
    hostEl.style.display = 'block';
    hostEl.style.width = '800px';
    document.body.appendChild(hostEl);

    try {
      wrappedFixture.componentRef.setInput('mode', 'edit');
      wrappedFixture.componentRef.setInput('ctx', ctx);
      wrappedFixture.componentRef.setInput('metaEntity', occurrenceEntity);
      wrappedFixture.componentRef.setInput('template', {
        metaEntityName: 'Occurrence',
        binding: 'occurrences',
        type: TemplateType.formList,
        cells: [],
      } as unknown as Template);
      wrappedFixture.componentRef.setInput('formGroup', formGroup);
      wrappedFixture.detectChanges();

      expect(hostEl.querySelector('lib-test-wrapped-layout')).not.toBeNull();

      const emptyBox = hostEl.querySelector('.form-list-empty') as HTMLElement | null;
      const addActivity = hostEl.querySelector('[data-testid="btn-add-row"]') as HTMLElement | null;
      const addMedia = hostEl.querySelector('[data-testid="gallery-add-media-btn"]') as HTMLElement | null;

      expect(emptyBox).not.toBeNull();
      expect(addActivity).not.toBeNull();
      expect(addMedia).not.toBeNull();

      const emptyRect = emptyBox!.getBoundingClientRect();
      const actRectEmpty = addActivity!.getBoundingClientRect();
      const mediaRectEmpty = addMedia!.getBoundingClientRect();
      expect(emptyRect.width).toBeGreaterThan(700);
      expect(Math.abs(actRectEmpty.top - mediaRectEmpty.top)).toBeLessThan(5);
      expect(mediaRectEmpty.left).toBeGreaterThan(actRectEmpty.left);
      expect(actRectEmpty.top).toBeGreaterThan(emptyRect.bottom - 1);

      activitiesArray.push(new UntypedFormGroup({ activity_template_name: new UntypedFormControl('Survey') }));
      wrappedFixture.detectChanges();

      const card = hostEl.querySelector('.form-list-card') as HTMLElement | null;
      const addActivityAfter = hostEl.querySelector('[data-testid="btn-add-row"]') as HTMLElement | null;
      const addMediaAfter = hostEl.querySelector('[data-testid="gallery-add-media-btn"]') as HTMLElement | null;

      expect(card).not.toBeNull();
      expect(addActivityAfter).not.toBeNull();
      expect(addMediaAfter).not.toBeNull();

      const cardRect = card!.getBoundingClientRect();
      const actRectPopulated = addActivityAfter!.getBoundingClientRect();
      const mediaRectPopulated = addMediaAfter!.getBoundingClientRect();
      expect(cardRect.width).toBeGreaterThan(700);
      expect(Math.abs(actRectPopulated.top - mediaRectPopulated.top)).toBeLessThan(5);
      expect(mediaRectPopulated.left).toBeGreaterThan(actRectPopulated.left);
      expect(actRectPopulated.top).toBeGreaterThan(cardRect.bottom - 1);
    } finally {
      hostEl.remove();
    }
  });

  it('should render tool-only form templates without a FormGroup and without NG01052 errors', () => {
    mockCells = [[
      {
        width: '12',
        height: '1',
        tool: {
          type: ToolType.Tree,
          metaEntityName: 'Occurrence',
          containerStyles: '',
          styles: '',
          label: '',
          modes: '',
        } as any,
      },
    ]];

    const layoutFixture = TestBed.createComponent(LayoutComponent);
    const consoleErrorSpy = spyOn(console, 'error').and.callThrough();

    layoutFixture.componentRef.setInput('ctx', {
      mode: 'view',
      metaEntityMap: new Map<string, MetaEntity>([['Occurrence', occurrenceEntity]]),
      metaPageMap: new Map(),
      formMap: new Map(),
    } as unknown as FormContext);
    layoutFixture.componentRef.setInput('template', {
      metaEntityName: 'Occurrence',
      binding: '',
      type: TemplateType.form,
      cells: [],
    } as unknown as Template);

    expect(() => layoutFixture.detectChanges()).not.toThrow();
    const ng01052Calls = consoleErrorSpy.calls
      .allArgs()
      .flat()
      .filter((arg) => String(arg).includes('NG01052'));
    expect(ng01052Calls.length).toBe(0);
    expect(layoutFixture.nativeElement.querySelector('lib-tool-view')).not.toBeNull();
  });
});

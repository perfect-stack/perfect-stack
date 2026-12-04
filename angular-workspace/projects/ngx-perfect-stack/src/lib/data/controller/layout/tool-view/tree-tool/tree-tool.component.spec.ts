import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NO_ERRORS_SCHEMA } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { Tree, TreeItem, TreeItemGroup } from '@angular/aria/tree';
import { BehaviorSubject, of } from 'rxjs';
import { TreeToolComponent } from './tree-tool.component';
import { DataService } from '../../../../data-service/data.service';
import { MetaEntityService } from '../../../../../meta/entity/meta-entity-service/meta-entity.service';
import { PropertySheetService } from '../../../../../template/property-sheet/property-sheet.service';
import { FormContext, FormService } from '../../../../data-edit/form-service/form.service';
import { ToastService } from '../../../../../utils/toasts/toast.service';
import { AttributeType, MetaEntity, VisibilityType } from '../../../../../domain/meta.entity';
import { ToolType, TreeTool } from '../../../../../domain/meta.page';

describe('TreeToolComponent', () => {
  let component: TreeToolComponent;
  let fixture: ComponentFixture<TreeToolComponent>;
  let mockDataService: jasmine.SpyObj<DataService>;
  let mockFormService: jasmine.SpyObj<FormService>;
  let mockToastService: jasmine.SpyObj<ToastService>;
  let mockModalService: jasmine.SpyObj<NgbModal>;
  let metaEntityMapSubject: BehaviorSubject<Map<string, MetaEntity>>;

  const createMethodMetaEntity = (enumeration: string[] = ['Animalia', 'Fungi', 'Plantae']): MetaEntity => ({
    name: 'Method',
    pluralName: 'Methods',
    icon: '',
    type: 'Database' as any,
    rootNode: true,
    timestamps: true,
    cacheExpiryInSecs: 0,
    permanentDelete: true,
    treeNode: false,
    attributes: [
      {
        name: 'method_name',
        label: 'Method name',
        description: '',
        unitOfMeasure: '',
        scale: '',
        type: AttributeType.Text,
        visibility: VisibilityType.Required,
        comparisonField: '',
        comparisonOperator: 'InsensitiveLike' as any,
        relationshipTarget: '',
        typeaheadSearch: [],
        rules: [],
        enumeration: [],
        discriminator: { discriminatorName: '', discriminatorType: '', entityMappingList: [] },
      },
      {
        name: 'target_taxa',
        label: 'Target taxa',
        description: '',
        unitOfMeasure: '',
        scale: '',
        type: AttributeType.Enumeration,
        visibility: VisibilityType.Visible,
        comparisonField: '',
        comparisonOperator: 'InsensitiveLike' as any,
        relationshipTarget: '',
        typeaheadSearch: [],
        rules: [],
        enumeration,
        discriminator: { discriminatorName: '', discriminatorType: '', entityMappingList: [] },
      },
    ],
  });

  const sampleMethods = [
    {
      id: 'm3',
      entityType: 'Method',
      method_name: 'Plant Monitoring',
      target_taxa: 'Plantae',
      children: [],
    },
    {
      id: 'm1',
      entityType: 'Method',
      method_name: 'Bird Capture',
      target_taxa: 'Animalia',
      children: [],
    },
    {
      id: 'm2',
      entityType: 'Method',
      method_name: 'five Minute Bird Count',
      target_taxa: 'Animalia|Plantae',
      children: [],
    },
    {
      id: 'm4',
      entityType: 'Method',
      method_name: 'Camera Trap Survey',
      target_taxa: 'Animalia',
      children: [],
    },
  ];

  const createTreeTool = (overrides: Partial<TreeTool> = {}): TreeTool => ({
    type: ToolType.Tree,
    containerStyles: '',
    styles: '',
    label: '',
    modes: '',
    channel: '',
    metaEntityName: 'Method',
    treeType: 'EntityChain',
    masterDetail: true,
    splitRatio: 4,
    initialDepth: 3,
    initialExpandDepth: 1,
    orderByName: 'method_name',
    orderByDir: 'ASC',
    filterAttribute: 'target_taxa',
    nodeTypes: {
      Method: {
        metaEntityName: 'Method',
        displayAttribute: 'method_name',
        badge: 'Method',
        badgeColor: 'primary',
        icon: 'folder',
      },
    },
    ...overrides,
  });

  const createDetailContext = (id: string, methodName: string): FormContext => ({
    metaName: 'Method',
    mode: 'view',
    id,
    metaPage: { templates: [] } as any,
    metaPageMap: new Map(),
    metaEntity: createMethodMetaEntity(),
    metaEntityMap: new Map([['Method', createMethodMetaEntity()]]),
    discriminatorMap: new Map(),
    dataMap: new Map([['Method', { id, method_name: methodName }]]),
    formMap: new Map(),
    paramMap: null,
    queryParamMap: null,
  });

  beforeEach(async () => {
    metaEntityMapSubject = new BehaviorSubject(new Map([['Method', createMethodMetaEntity()]]));
    const mockMetaEntityService = {
      metaEntityMap$: metaEntityMapSubject.asObservable(),
    };

    mockDataService = jasmine.createSpyObj<DataService>('DataService', ['findRootTree', 'findChildren', 'save']);
    mockDataService.findRootTree.and.returnValue(of(sampleMethods.map((m) => ({ ...m }))));

    mockFormService = jasmine.createSpyObj<FormService>('FormService', ['loadFormContext']);
    mockFormService.loadFormContext.and.callFake((_entityType, _mode, id) => {
      const found = sampleMethods.find((m) => m.id === id);
      return of(createDetailContext(id || 'm1', found?.method_name || 'Method'));
    });

    mockToastService = jasmine.createSpyObj<ToastService>('ToastService', ['showSuccess', 'showError']);
    mockModalService = jasmine.createSpyObj<NgbModal>('NgbModal', ['open']);
    const mockPropertySheetService = jasmine.createSpyObj<PropertySheetService>('PropertySheetService', ['edit']);
    const mockRouter = jasmine.createSpyObj<Router>('Router', ['navigate']);

    await TestBed.configureTestingModule({
      declarations: [TreeToolComponent],
      imports: [FormsModule, Tree, TreeItem, TreeItemGroup],
      providers: [
        { provide: DataService, useValue: mockDataService },
        { provide: MetaEntityService, useValue: mockMetaEntityService },
        { provide: PropertySheetService, useValue: mockPropertySheetService },
        { provide: FormService, useValue: mockFormService },
        { provide: ToastService, useValue: mockToastService },
        { provide: NgbModal, useValue: mockModalService },
        { provide: Router, useValue: mockRouter },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(TreeToolComponent);
    component = fixture.componentInstance;
  });

  it('sorts root methods alphabetically ascending and selects the first sorted item', () => {
    component.treeTool = createTreeTool();
    fixture.detectChanges();

    expect(component.rootNodes.map((n) => n.method_name)).toEqual([
      'Bird Capture',
      'Camera Trap Survey',
      'five Minute Bird Count',
      'Plant Monitoring',
    ]);
    expect(component.selectedNode?.id).toBe('m1');
  });

  it('sorts root methods descending when orderByDir is DESC', () => {
    component.treeTool = createTreeTool({ orderByDir: 'DESC' });
    fixture.detectChanges();

    expect(component.rootNodes.map((n) => n.method_name)).toEqual([
      'Plant Monitoring',
      'five Minute Bird Count',
      'Camera Trap Survey',
      'Bird Capture',
    ]);
  });

  it('renders dynamic filter options from MetaEntity enumeration', () => {
    component.treeTool = createTreeTool();
    fixture.detectChanges();

    const selectEl: HTMLSelectElement = fixture.nativeElement.querySelector('[data-testid="tree-filter-select"]');
    expect(selectEl).toBeTruthy();

    const optionTexts = Array.from(selectEl.options).map((o) => o.textContent?.trim());
    expect(optionTexts).toEqual(['All', 'Animalia', 'Fungi', 'Plantae']);

    metaEntityMapSubject.next(new Map([['Method', createMethodMetaEntity(['Animalia', 'Chromista', 'Fungi', 'Plantae'])]]));
    fixture.detectChanges();

    const updatedOptionTexts = Array.from(selectEl.options).map((o) => o.textContent?.trim());
    expect(updatedOptionTexts).toEqual(['All', 'Animalia', 'Chromista', 'Fungi', 'Plantae']);
  });

  it('filters single and pipe-delimited target_taxa values while keeping alphabetical order', () => {
    component.treeTool = createTreeTool();
    fixture.detectChanges();

    component.onFilterChange('Plantae');
    fixture.detectChanges();

    expect(component.rootNodes.map((n) => n.method_name)).toEqual([
      'five Minute Bird Count',
      'Plant Monitoring',
    ]);
    expect(component.selectedNode?.id).toBe('m2');

    component.onFilterChange('Animalia');
    fixture.detectChanges();

    expect(component.rootNodes.map((n) => n.method_name)).toEqual([
      'Bird Capture',
      'Camera Trap Survey',
      'five Minute Bird Count',
    ]);
    // m2 ('five Minute Bird Count') was already selected and remains visible under Animalia
    expect(component.selectedNode?.id).toBe('m2');

    component.onFilterChange(null);
    fixture.detectChanges();

    expect(component.rootNodes.length).toBe(4);
  });

  it('keeps filter control visible when a filter yields zero matches and allows clearing the filter', () => {
    component.treeTool = createTreeTool();
    fixture.detectChanges();

    component.onFilterChange('Fungi');
    fixture.detectChanges();

    expect(component.rootNodes.length).toBe(0);
    expect(component.selectedNode).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-testid="tree-filter-select"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-testid="tree-filter-empty"]')).toBeTruthy();

    const clearBtn: HTMLButtonElement = fixture.nativeElement.querySelector('[data-testid="tree-filter-clear-btn"]');
    expect(clearBtn).toBeTruthy();
    clearBtn.click();
    fixture.detectChanges();

    expect(component.selectedFilterValue).toBeNull();
    expect(component.rootNodes.length).toBe(4);
    expect(component.selectedNode?.id).toBe('m1');
  });

  it('renders tree node labels in alphabetical ascending order in the DOM', () => {
    component.treeTool = createTreeTool();
    fixture.detectChanges();

    const labels = Array.from(
      fixture.nativeElement.querySelectorAll('.ps-tree-node-link') as NodeListOf<HTMLElement>
    ).map((el) => el.textContent?.trim());

    expect(labels).toEqual([
      'Bird Capture',
      'Camera Trap Survey',
      'five Minute Bird Count',
      'Plant Monitoring',
    ]);
  });

  it('prompts before discarding unsaved edits when filter change hides the dirty selected node', () => {
    component.treeTool = createTreeTool();
    fixture.detectChanges();

    component.detailMode = 'edit';
    spyOn(component, 'isDetailDirty').and.returnValue(true);
    const confirmSpy = spyOn(component, 'confirmDiscardUnsavedChanges').and.returnValue(of(false));

    component.onFilterChange('Plantae');
    fixture.detectChanges();

    expect(confirmSpy).toHaveBeenCalled();
    expect(component.selectedFilterValue).toBeNull();
    expect(component.rootNodes.length).toBe(4);
    expect(component.selectedNode?.id).toBe('m1');
  });
});

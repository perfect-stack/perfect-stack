import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, NgControl } from '@angular/forms';
import { of, Subject } from 'rxjs';
import { AttributeType, MetaAttribute } from '../../../../../domain/meta.entity';
import { DataService } from '../../../../data-service/data.service';
import { SelectControlComponent } from './select-control.component';

describe('SelectControlComponent', () => {
  let component: SelectControlComponent;
  let fixture: ComponentFixture<SelectControlComponent>;
  let mockDataService: jasmine.SpyObj<DataService>;

  beforeEach(async () => {
    mockDataService = jasmine.createSpyObj('DataService', ['findAll', 'findByIdUsingCache']);

    await TestBed.configureTestingModule({
      imports: [FormsModule],
      declarations: [SelectControlComponent],
      providers: [
        {
          provide: NgControl,
          useValue: {
            name: 'dataset',
            control: new FormControl(null),
            valueAccessor: null,
          },
        },
        {
          provide: DataService,
          useValue: mockDataService,
        },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(SelectControlComponent);
    component = fixture.componentInstance;
    component.mode = 'search';
    component.attribute = {
      name: 'dataset',
      label: 'Dataset',
      type: AttributeType.ManyToOne,
      relationshipTarget: 'Dataset',
    } as MetaAttribute;
  });

  it('should render a blank null option at the top without placeholder text when options have loaded', () => {
    mockDataService.findAll.and.returnValue(
      of({
        totalCount: 2,
        resultList: [
          { id: 'd-2', name: 'CARMON Freshwater', sort_index: 1 },
          { id: 'd-1', name: 'CARMON Birds', sort_index: 0 },
        ],
      } as any),
    );

    fixture.detectChanges();

    const options = Array.from(fixture.nativeElement.querySelectorAll('select option')) as HTMLOptionElement[];
    expect(options.length).toBe(3);
    expect(options[0].textContent?.trim()).toBe('');
    expect(options[0].textContent).not.toContain('-- Select');
    expect(options[1].textContent?.trim()).toBe('CARMON Birds');
    expect(options[2].textContent?.trim()).toBe('CARMON Freshwater');
  });

  it('should display loading text only while loading options', () => {
    const response$ = new Subject<any>();
    mockDataService.findAll.and.returnValue(response$.asObservable());

    fixture.detectChanges();

    let options = Array.from(fixture.nativeElement.querySelectorAll('select option')) as HTMLOptionElement[];
    expect(options.length).toBe(1);
    expect(options[0].textContent?.trim()).toBe('Loading dataset...');

    response$.next({
      totalCount: 1,
      resultList: [{ id: 'd-1', name: 'CARMON Birds', sort_index: 0 }],
    });
    response$.complete();
    fixture.detectChanges();

    options = Array.from(fixture.nativeElement.querySelectorAll('select option')) as HTMLOptionElement[];
    expect(options.length).toBe(2);
    expect(options[0].textContent?.trim()).toBe('');
    expect(options[1].textContent?.trim()).toBe('CARMON Birds');
  });

  it('should resolve selected entity via writeValue and emit id on change', () => {
    mockDataService.findAll.and.returnValue(
      of({
        totalCount: 2,
        resultList: [
          { id: 'd-1', name: 'CARMON Birds', sort_index: 0 },
          { id: 'd-2', name: 'CARMON Freshwater', sort_index: 1 },
        ],
      } as any),
    );

    let emittedId: any;
    component.registerOnChange((val: any) => {
      emittedId = val;
    });

    fixture.detectChanges();

    component.writeValue('d-2');
    expect(component.selectedEntity?.name).toBe('CARMON Freshwater');

    component.onModelChange(null);
    expect(emittedId).toBeNull();
  });
});

import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormsModule } from '@angular/forms';
import { ControllerListComponent } from './controller-list.component';
import { PropertySheetService } from '../../../../template/property-sheet/property-sheet.service';
import { CONTROLLER_LIST } from '../../../../ngx-perfect-stack-controller-list';
import { STANDARD_CONTROLLERS, standardControllers } from '../../../../data/controller/standard-controllers';

describe('ControllerListComponent', () => {
  let propertySheetServiceSpy: jasmine.SpyObj<PropertySheetService>;

  beforeEach(() => {
    propertySheetServiceSpy = jasmine.createSpyObj('PropertySheetService', ['editWithPropertyList']);
  });

  function setupTestBed(providers: any[]): ComponentFixture<ControllerListComponent> {
    TestBed.configureTestingModule({
      declarations: [ControllerListComponent],
      imports: [FormsModule],
      providers: [
        { provide: PropertySheetService, useValue: propertySheetServiceSpy },
        ...providers,
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(ControllerListComponent);
    return fixture;
  }

  it('should render controllers without throwing NG0201 when CONTROLLER_LIST is not provided', () => {
    const fixture = setupTestBed([
      { provide: STANDARD_CONTROLLERS, useValue: standardControllers },
    ]);
    const component = fixture.componentInstance;
    component.controllers = [
      {
        name: 'ObservationSummaryPanelController',
        class: 'SearchController',
      },
    ];

    expect(() => fixture.detectChanges()).not.toThrow();
    expect(component.getControllerList()).toEqual(['SearchController']);

    const select: HTMLSelectElement = fixture.nativeElement.querySelector('select');
    expect(select).toBeTruthy();
    const optionTexts = Array.from(select.options).map((o) => o.textContent?.trim());
    expect(optionTexts).toEqual(['SearchController']);
  });

  it('should combine CONTROLLER_LIST and STANDARD_CONTROLLERS when both are provided', () => {
    const fixture = setupTestBed([
      { provide: CONTROLLER_LIST, useValue: { controllers: ['CustomController'] } },
      { provide: STANDARD_CONTROLLERS, useValue: standardControllers },
    ]);
    const component = fixture.componentInstance;
    component.controllers = [
      {
        name: 'CustomPanelController',
        class: 'CustomController',
      },
    ];

    fixture.detectChanges();
    expect(component.getControllerList()).toEqual(['CustomController', 'SearchController']);
  });

  it('should return an empty list without throwing when neither token is provided', () => {
    const fixture = setupTestBed([]);
    const component = fixture.componentInstance;
    component.controllers = [
      {
        name: 'ObservationSummaryPanelController',
        class: 'SearchController',
      },
    ];

    expect(() => fixture.detectChanges()).not.toThrow();
    expect(component.getControllerList()).toEqual([]);
  });

  it('should handle onSettings safely when controller class provider exists or is missing', () => {
    const mockControllerInstance = {
      propertyList: [{ name: 'channel', type: 'string' }],
    };
    const fixture = setupTestBed([
      { provide: STANDARD_CONTROLLERS, useValue: standardControllers },
      { provide: 'SearchController', useValue: mockControllerInstance },
    ]);
    const component = fixture.componentInstance;

    const validController = { name: 'Panel', class: 'SearchController' };
    component.onSettings(validController);
    expect(propertySheetServiceSpy.editWithPropertyList).toHaveBeenCalledWith(
      'Panel',
      validController,
      mockControllerInstance.propertyList as any
    );

    const unknownController = { name: 'Unknown', class: 'MissingController' };
    expect(() => component.onSettings(unknownController)).not.toThrow();
  });
});

import { of } from 'rxjs';
import { FormControl, FormGroup } from '@angular/forms';
import { SearchControllerService } from './search-controller.service';
import { DataService } from '../data-service/data.service';
import { FormContext, FormService } from '../data-edit/form-service/form.service';

describe('SearchControllerService', () => {
  let service: SearchControllerService;
  let mockDataService: jasmine.SpyObj<DataService>;
  let mockFormService: jasmine.SpyObj<FormService>;
  let ctx: FormContext;

  beforeEach(() => {
    mockDataService = jasmine.createSpyObj<DataService>('DataService', ['findByCriteria']);
    mockDataService.findByCriteria.and.returnValue(of({ resultList: [], totalCount: 0 } as any));
    mockFormService = jasmine.createSpyObj<FormService>('FormService', [
      'updateFormGroupForDataMapItemQueryMany',
    ]);

    service = new SearchControllerService(mockDataService, mockFormService);
    service.channel = 'observationSummaryPanel';
    service.criteria = 'observationSummaryPanelCriteria';
    service.query = 'observationSummary';
    service.results = 'observationSummarySearchResults';

    ctx = {
      mode: 'view',
      paramMap: new Map([['id', 'event-1']]) as any,
      metaEntityMap: new Map(),
      metaPage: {
        dataQueryList: [
          {
            dataName: 'observationSummary',
            queryName: 'EventObservationSummary',
            metaEntityName: 'EventObservationSummaryResult',
            fieldName: 'event_id',
            parameter: 'id',
            orderByName: 'species_count',
            orderByDir: 'DESC',
          },
        ],
      },
      formMap: new Map<string, any>([
        [
          'observationSummaryPanelCriteria',
          new FormGroup({
            pageNumber: new FormControl(1),
            pageSize: new FormControl(50),
            collectionSize: new FormControl(0),
          }),
        ],
        ['observationSummarySearchResults', new FormGroup({})],
      ]),
    } as unknown as FormContext;
  });

  it('runs search when channel is "*" (init) or matches controller channel', () => {
    service.onAction(ctx, '*', 'init');
    expect(mockDataService.findByCriteria).toHaveBeenCalledTimes(1);

    service.onAction(ctx, 'observationSummaryPanel', 'search');
    expect(mockDataService.findByCriteria).toHaveBeenCalledTimes(2);
  });

  it('ignores actions dispatched on a different channel', () => {
    service.onAction(ctx, 'observationSummaryFilter', 'filterChange');
    expect(mockDataService.findByCriteria).not.toHaveBeenCalled();
  });

  it('runs search when both controller channel and action channel are empty', () => {
    service.channel = '';
    service.onAction(ctx, '', 'search');
    expect(mockDataService.findByCriteria).toHaveBeenCalledTimes(1);
  });
});

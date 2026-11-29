import { Test } from '@nestjs/testing';
import { DataService } from './data.service';
import { MetaEntityService } from '../meta/meta-entity/meta-entity.service';
import { OrmService } from '../orm/orm.service';
import { QueryService } from './query.service';
import { EventService } from '../event/event.service';
import { DiscriminatorService } from './discriminator.service';
import { MediaRepositoryService } from '../media/media-repository.service';
import { ValidationService } from './validation.service';
import { AttributeType, MetaEntity } from '../domain/meta.entity';

describe('DataService.normalizeDateTimeAttributes', () => {
  let dataService: DataService;

  beforeEach(async () => {
    const moduleRef = await Test.createTestingModule({
      providers: [
        DataService,
        { provide: MetaEntityService, useValue: {} },
        { provide: OrmService, useValue: {} },
        { provide: QueryService, useValue: {} },
        { provide: EventService, useValue: {} },
        { provide: DiscriminatorService, useValue: {} },
        { provide: MediaRepositoryService, useValue: {} },
        { provide: ValidationService, useValue: {} },
      ],
    }).compile();

    dataService = moduleRef.get(DataService);
  });

  const metaEntity = {
    name: 'Event',
    attributes: [
      { name: 'start_datetime', type: AttributeType.DateTime },
      { name: 'end_datetime', type: AttributeType.DateTime },
      { name: 'pure_date', type: AttributeType.Date },
    ],
  } as unknown as MetaEntity;

  it('converts unzoned YYYY-MM-DD on DateTime attributes as Pacific/Auckland midnight to UTC', () => {
    const payload: any = {
      start_datetime: '2026-10-01', // NZDT (+13:00)
      end_datetime: '2026-07-01',   // NZST (+12:00)
      pure_date: '2026-10-01',
    };

    dataService.normalizeDateTimeAttributes(payload, metaEntity);

    expect(payload.start_datetime).toBe('2026-09-30T11:00:00Z');
    expect(payload.end_datetime).toBe('2026-06-30T12:00:00Z');
    expect(payload.pure_date).toBe('2026-10-01');
  });

  it('converts naive SQL/ISO timestamps on DateTime attributes as Pacific/Auckland and leaves zoned ISO untouched', () => {
    const payload: any = {
      start_datetime: '2026-10-01 00:00:00',
      end_datetime: '2026-10-31T11:00:00.000Z',
    };

    dataService.normalizeDateTimeAttributes(payload, metaEntity);

    expect(payload.start_datetime).toBe('2026-09-30T11:00:00Z');
    expect(payload.end_datetime).toBe('2026-10-31T11:00:00.000Z');
  });
});

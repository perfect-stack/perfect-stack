import { AuthenticationModule } from './authentication/authentication.module';
import { AuthenticationService } from './authentication/authentication.service';
import { AuditModule } from './audit/audit.module';
import { BatchModule } from './batch/batch.module';
import { BatchJob } from './batch/batch-job';
import { BatchService } from './batch/batch.service';
import { PublicApi } from './authentication/public-api';
import { JwtAuthGuard } from './authentication/jwt-auth.guard';
import { ClientConfigModule } from './client/config/client-config.module';
import { ClientConfigService } from './client/config/client-config.service';
import { DataModule } from './data/data.module';
import { DataImportModule } from './data/import/data-import.module';
import { DataService } from './data/data.service';
import { UpdateSortIndexRequest } from './data/update-sort-index.request';
import { EsriModule, ESRIModule } from './esri/esri.module';
import {
  ESRIService,
  EsriService,
  EsriElevationResult,
} from './esri/esri.service';
import { EventModule } from './event/event.module';
import { DiscriminatorMapping } from './data/discriminator.service';
import { DiscriminatorService } from './data/discriminator.service';
import { FileRepositoryModule } from './file/file-repository.module';
import { FileRepositoryService } from './file/file-repository.service';
import { JobModule } from './job/job.module';
import { JobService } from './job/job.service';
import { Job, JobExecutionContext, JobHandler, TaskJobHandler, StepJobHandler } from './job/job.model';
import { JobSearchQuery } from './job/job-search.query';
import { KnexModule } from './knex/knex.module';
import { MapModule } from './map/map.module';
import { MapService } from './map/map.service';
import { OrmModule } from './orm/orm.module';
import { OrmService } from './orm/orm.service';
import { QueryService } from './data/query.service';
import { TypeaheadService } from './typeahead/typeahead.service';
import { TypeaheadModule } from './typeahead/typeahead.module';
import { MetaEntityModule } from './meta/meta-entity/meta-entity.module';
import { MetaEntityService } from './meta/meta-entity/meta-entity.service';
import { MetaMenuModule } from './meta/meta-menu/meta-menu.module';
import { MetaPageModule } from './meta/meta-page/meta-page.module';
import { MetaRoleModule } from './meta/meta-role/meta-role.module';
import { MediaRepositoryModule } from './media/media-repository.module';
import {
  MediaAccessAction,
  MediaAccessValidator,
  MediaRepositoryService,
} from './media/media-repository.service';
import { MigrateModule } from './migrate/mirgrate.module';
import { RuleModule } from './data/rule/rule.module';
import { SettingsModule } from './settings/settings.module';
import { SettingsService } from './settings/settings.service';
import { MetaEditGuard } from './meta/meta-edit/meta-edit.guard';
import {
  MetaEditActionPermit,
  META_EDIT_ACTION_PERMIT,
} from './meta/meta-edit/meta-edit-action-permit.decorator';
import { MetaEditControlValue } from './meta/meta-edit/meta-edit-control-value';

export {
  AuthenticationModule,
  AuthenticationService,
  AuditModule,
  PublicApi,
  JwtAuthGuard,
  MetaEditGuard,
  MetaEditActionPermit,
  META_EDIT_ACTION_PERMIT,
  MetaEditControlValue,
};
export { BatchModule, BatchJob, BatchService };
export { ClientConfigModule, ClientConfigService };
export {
  DataModule,
  DataImportModule,
  DataService,
  UpdateSortIndexRequest,
  DiscriminatorMapping,
  DiscriminatorService,
  QueryService,
};
export * from './domain/entity';
export * from './domain/meta.entity';
export * from './domain/meta.menu';
export * from './data/query.request';
export * from './data/query.response';
export * from './data/import';
export {
  EsriModule,
  ESRIModule,
  ESRIService,
  EsriService,
  EsriElevationResult,
};
export { EventModule };
export {
  JobModule,
  JobService,
  Job,
  JobExecutionContext,
  JobHandler,
  TaskJobHandler,
  StepJobHandler,
  JobSearchQuery,
};
export { FileRepositoryModule, FileRepositoryService };
export { KnexModule };
export { MapModule, MapService };
export {
  Nztm,
  LatLng,
  GeoJsonPoint,
  parseGeoJsonGeometry,
  isWithinNztmBounds,
  haversineDistanceMeters,
  calculateLineMidpoint,
  isGeometryPolygon,
  isValidGeoJsonPoint,
} from './map/map.service';
export { MigrateModule };
export { OrmModule, OrmService };
export { TypeaheadModule, TypeaheadService };

export {
  MediaAccessAction,
  MediaAccessValidator,
  MediaRepositoryModule,
  MediaRepositoryService,
};
export { MetaEntityModule, MetaEntityService };
export { MetaMenuModule };
export { MetaPageModule };
export { MetaRoleModule };
export { RuleModule };
export { SettingsModule, SettingsService };

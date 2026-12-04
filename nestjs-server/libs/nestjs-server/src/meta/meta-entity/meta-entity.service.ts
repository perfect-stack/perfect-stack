import { Injectable, Logger} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OrmService } from '../../orm/orm.service';
import {
  AttributeType,
  EntityType,
  MetaAttribute,
  MetaEntity,
} from '../../domain/meta.entity';
import { EntityResponse } from '../../domain/response/entity.response';
import { DataTypes, Utils } from 'sequelize';
import { FileRepositoryService } from '../../file/file-repository.service';
import { ModelCtor } from 'sequelize-typescript';
import { DeleteAttributeRequest } from './delete-attribute.request';
import { EventService } from '../../event/event.service';
import { MetaEditControlValue } from '../meta-edit/meta-edit-control-value';
import { isMetaCacheEnabledFor } from '../meta-edit/meta-edit-utils';

@Injectable()
export class MetaEntityService {
  static readonly META_ENTITY_DIR = 'entities';

  private readonly logger = new Logger(MetaEntityService.name);
  private cacheMap: Map<string, MetaEntity> | null = null;
  private cacheLoadPromise: Promise<Map<string, MetaEntity>> | null = null;

  constructor(
    protected readonly ormService: OrmService,
    protected readonly fileRepositoryService: FileRepositoryService,
    protected readonly eventService: EventService,
    protected readonly configService: ConfigService,
  ) {}

  cacheReset(): void {
    this.cacheMap = null;
    this.cacheLoadPromise = null;
  }

  private isCacheEnabled(): boolean {
    return isMetaCacheEnabledFor(this.configService, MetaEditControlValue.Entity);
  }

  private async loadAllIntoMap(): Promise<Map<string, MetaEntity>> {
    const resultMap = new Map<string, MetaEntity>();
    const fileNames = await this.fileRepositoryService.listFiles(
      MetaEntityService.META_ENTITY_DIR,
    );

    //this.logger.log(`Found meta-data files: ${fileNames}`);

    if (fileNames && fileNames.length > 0) {
      const metaEntities = await Promise.all(
        fileNames.map((nextName) =>
          this.readMetaEntityFromFile(this.toMetaName(nextName)),
        ),
      );
      for (const metaEntity of metaEntities) {
        resultMap.set(metaEntity.name, metaEntity);
      }
    }
    return resultMap;
  }

  async findAllMap(): Promise<Map<string, MetaEntity>> {
    if (!this.isCacheEnabled()) {
      return this.loadAllIntoMap();
    }

    if (this.cacheMap) {
      return this.cacheMap;
    }

    if (!this.cacheLoadPromise) {
      const loadPromise = this.loadAllIntoMap()
        .then((map) => {
          if (this.cacheLoadPromise === loadPromise) {
            this.cacheMap = map;
            this.cacheLoadPromise = null;
          }
          return map;
        })
        .catch((err) => {
          if (this.cacheLoadPromise === loadPromise) {
            this.cacheLoadPromise = null;
          }
          throw err;
        });
      this.cacheLoadPromise = loadPromise;
    }

    return this.cacheLoadPromise;
  }

  async findAll(): Promise<MetaEntity[]> {
    const metaEntityMap = await this.findAllMap();
    return Array.from(metaEntityMap.values());
  }

  private async readMetaEntityFromFile(metaName: string): Promise<MetaEntity> {
    const metaFileName =
      MetaEntityService.META_ENTITY_DIR + '/' + this.toFileName(metaName);
    const metaEntityFromFile = JSON.parse(
      await this.fileRepositoryService.readFile(metaFileName),
    );

    const metaEntity: MetaEntity = Object.assign(
      new MetaEntity(),
      metaEntityFromFile,
    );

    for (let i = 0; i < metaEntity.attributes.length; i++) {
      const nextAttribute = metaEntity.attributes[i];
      metaEntity.attributes[i] = Object.assign(
        new MetaAttribute(),
        nextAttribute,
      );
    }
    return metaEntity;
  }

  async findOne(metaName: string): Promise<MetaEntity> {
    if (this.isCacheEnabled()) {
      const metaEntityMap = await this.findAllMap();
      const metaEntity = metaEntityMap.get(metaName);
      if (!metaEntity) {
        throw new Error(`Unable to find MetaEntity ${metaName}`);
      }
      return metaEntity;
    }

    return this.readMetaEntityFromFile(metaName);
  }

  async create(metaEntity: MetaEntity): Promise<EntityResponse> {
    const metaFileName =
      MetaEntityService.META_ENTITY_DIR +
      '/' +
      this.toFileName(metaEntity.name);

    await this.fileRepositoryService.writeFile(
      metaFileName,
      JSON.stringify(metaEntity, null, 2),
    );
    this.cacheReset();

    return;
  }

  async update(metaEntity: MetaEntity): Promise<EntityResponse> {
    const metaFileName =
      MetaEntityService.META_ENTITY_DIR +
      '/' +
      this.toFileName(metaEntity.name);

    await this.fileRepositoryService.writeFile(
      metaFileName,
      JSON.stringify(metaEntity, null, 2),
    );
    this.cacheReset();

    return;
  }

  archive(): Promise<void> {
    this.cacheReset();
    return;
  }

  toMetaName(filename: string) {
    if (filename.endsWith('.json')) {
      return filename.substring(0, filename.indexOf('.json'));
    } else {
      throw new Error(`File name of "${filename}" does not end with .json`);
    }
  }

  toFileName(metaName: string) {
    return metaName + '.json';
  }

  async syncMetaModelWithDatabase(alterDatabase: boolean): Promise<void> {
    const metaEntities = await this.findAll();
    const databaseEntities = metaEntities.filter(
      (me) => me.type === EntityType.Database,
    );

    const entityModelMap = new Map<string, any>();
    for (const nextMetaEntity of databaseEntities) {
      // If timestamps is defined then use that value, otherwise fallback to true
      const timestamps =
        'timestamps' in nextMetaEntity ? nextMetaEntity.timestamps : true;

      const modelAttributeList = {};
      for (const nextMetaAttribute of nextMetaEntity.attributes) {
        let modelAttribute;
        if (
          nextMetaAttribute.type === AttributeType.Identifier ||
          nextMetaAttribute.type === AttributeType.Text
        ) {
          modelAttribute = {
            type: DataTypes.STRING,
            allowNull: true,
          };

          if (nextMetaAttribute.name === 'id') {
            modelAttribute['primaryKey'] = true;
          }
        }

        if (nextMetaAttribute.type === AttributeType.Html) {
          modelAttribute = {
            type: DataTypes.TEXT,
            allowNull: true,
          };
        }

        if (nextMetaAttribute.type === AttributeType.Boolean) {
          modelAttribute = {
            type: DataTypes.BOOLEAN,
            allowNull: true,
          };
        }

        if (nextMetaAttribute.type === AttributeType.Enumeration) {
          modelAttribute = {
            type: DataTypes.TEXT,
            allowNull: true,
          };
        }

        if (nextMetaAttribute.type === AttributeType.Date) {
          modelAttribute = {
            type: DataTypes.DATEONLY,
            allowNull: true,

            // This little bit of ugly is needed to deal with how the FormGroups need to be
            // initialised with a value (e.g. '') but the current sequelize logic doesn't
            // convert empty string date values into null.
            set(value: any) {
              if (value != null && value.length === 0) {
                value = null;
              }
              this.setDataValue(nextMetaAttribute.name, value);
            },
          };
        }

        if (nextMetaAttribute.type === AttributeType.DateTime) {
          modelAttribute = {
            type: DataTypes.DATE,
            allowNull: true,

            // This little bit of ugly is needed to deal with how the FormGroups need to be
            // initialised with a value (e.g. '') but the current sequelize logic doesn't
            // convert empty string date values into null.
            set(value: any) {
              if (value != null && value.length === 0) {
                value = null;
              }
              this.setDataValue(nextMetaAttribute.name, value);
            },
          };
        }

        if (nextMetaAttribute.type === AttributeType.Time) {
          modelAttribute = {
            type: DataTypes.TIME,
            allowNull: true,

            // This little bit of ugly is needed to deal with how the FormGroups need to be
            // initialised with a value (e.g. '') but the current sequelize logic doesn't
            // convert empty string date/time values into null.
            set(value: any) {
              if (value != null && value.length === 0) {
                value = null;
              }
              this.setDataValue(nextMetaAttribute.name, value);
            },
          };
        }

        if (nextMetaAttribute.type === AttributeType.Double) {
          modelAttribute = {
            type: DataTypes.DOUBLE,
            allowNull: true,
          };
        }

        if (nextMetaAttribute.type === AttributeType.Integer) {
          modelAttribute = {
            type: DataTypes.INTEGER,
            allowNull: true,
          };
        }

        if (nextMetaAttribute.type === AttributeType.SelectMultiple) {
          modelAttribute = {
            type: DataTypes.STRING,
            allowNull: true,
          };
        }

        if (nextMetaAttribute.type === AttributeType.Geometry) {
          const isSqlite =
            this.ormService?.sequelize?.getDialect
              ? this.ormService.sequelize.getDialect() === "sqlite"
              : false;

          modelAttribute = isSqlite
            ? {
                type: DataTypes.JSON,
                allowNull: true,
                set(value: any) {
                  if (
                    value != null &&
                    (value === "" ||
                      (typeof value === "object" &&
                        Object.keys(value).length === 0))
                  ) {
                    value = null;
                  } else if (typeof value === "string") {
                    try {
                      value = JSON.parse(value);
                    } catch (e) {
                      // leave as string if not valid JSON
                    }
                  }
                  this.setDataValue(nextMetaAttribute.name, value);
                },
              }
            : {
                type: DataTypes.GEOMETRY("GEOMETRY", 4326),
                allowNull: true,
                set(value: any) {
                  if (
                    value != null &&
                    (value === "" ||
                      (typeof value === "object" &&
                        Object.keys(value).length === 0))
                  ) {
                    value = null;
                  }
                  this.setDataValue(nextMetaAttribute.name, value);
                },
              };
        }

        if (modelAttribute) {
          modelAttributeList[nextMetaAttribute.name] = modelAttribute;
        }
      }

      // Manually add the created_at and updated_at attributes, because otherwise sequelize gets tangled up with the
      // different naming conventions  (model/column) and attempts to create them as "createdAt/created_at" but we only
      // want "created_at/created_id".
      if(timestamps) {
        const createdAt = {
          type: DataTypes.DATE,
          allowNull: true,

          // This little bit of ugly is needed to deal with how the FormGroups need to be
          // initialised with a value (e.g. '') but the current sequelize logic doesn't
          // convert empty string date values into null.
          set(value: any) {
            if (value != null && value.length === 0) {
              value = null;
            }
            this.setDataValue("created_at", value);
          },
        };

        const updatedAt = {
          type: DataTypes.DATE,
          allowNull: true,

          // This little bit of ugly is needed to deal with how the FormGroups need to be
          // initialised with a value (e.g. '') but the current sequelize logic doesn't
          // convert empty string date values into null.
          set(value: any) {
            if (value != null && value.length === 0) {
              value = null;
            }
            this.setDataValue("updated_at", value);
          },
        };

        modelAttributeList["created_at"] = createdAt;
        modelAttributeList["updated_at"] = updatedAt;
      }

      let entityModel;
      if(timestamps) {
          entityModel = this.ormService.sequelize.define(
              nextMetaEntity.name,
              modelAttributeList,
              {
                  freezeTableName: true,
                  timestamps: true,
                  createdAt: 'created_at',
                  updatedAt: 'updated_at',
                  underscored: true,
              },
          );
      }
      else {
          entityModel = this.ormService.sequelize.define(
              nextMetaEntity.name,
              modelAttributeList,
              {
                  freezeTableName: true,
                  timestamps: false,  // always false we will manage this ourselves
                  underscored: true,
              },
          );
      }

      entityModelMap.set(nextMetaEntity.name, entityModel);
    }

    // second pass create the relationships
    const metaEntityMap = new Map<string, MetaEntity>();
    for (const nextMetaEntity of databaseEntities) {
      metaEntityMap.set(nextMetaEntity.name, nextMetaEntity);
    }

    for (const nextMetaEntity of databaseEntities) {
      for (const nextMetaAttribute of nextMetaEntity.attributes) {
        if (this.isSimpleRelationship(nextMetaAttribute)) {
          await this.createSimpleRelationship(
            entityModelMap,
            metaEntityMap,
            nextMetaEntity,
            nextMetaAttribute,
          );
        }

        if (this.isPolyRelationship(nextMetaAttribute)) {
          await this.createPolyRelationship(
            entityModelMap,
            nextMetaEntity,
            nextMetaAttribute,
          );
        }
      }
    }

    // Now that the models are fully defined, ask Sequelize to sync the model schema with the database
    if (alterDatabase) {
      this.logger.log("Starting syncMetaModelWithDatabase: synchronizing models with database (alter: true)...");
      try {
        await this.eventService.dispatchOnBeforeSchemaUpdate();

        const isSqlite = this.ormService.sequelize.getDialect() === "sqlite";
        if (isSqlite) {
          // Drop any leftover backup tables from previous failed sync attempts
          await this.ormService.sequelize.query("DROP TABLE IF EXISTS Species_backup;");
          await this.ormService.sequelize.query("DROP TABLE IF EXISTS AssertionType_backup;");
          await this.ormService.sequelize.query("DROP TABLE IF EXISTS Protocol_backup;");
          await this.ormService.sequelize.query("DROP TABLE IF EXISTS Assertion_backup;");
          await this.ormService.sequelize.query("PRAGMA foreign_keys = OFF;");
        }

        try {
          await this.ormService.sequelize.sync({alter: true});
        } catch (syncErr: any) {
          // If standard bulk sync fails (e.g. on PostgreSQL due to already existing columns/constraints),
          // sync model-by-model tolerating duplicate column/table/constraint errors for idempotency
          if (!isSqlite) {
            this.logger.warn(`Initial sequelize.sync failed (${syncErr.message}), retrying model-by-model...`);
            const sortedModels = this.ormService.sequelize.modelManager.getModelsTopoSortedByForeignKey() || this.ormService.sequelize.modelManager.models;
            const modelsToSync = [...sortedModels].reverse();
            for (const model of modelsToSync) {
              try {
                await (model as any).sync({alter: true});
              } catch (modelErr: any) {
                const pgCode = modelErr.original?.code;
                // 42701: duplicate_column, 42P07: duplicate_table, 42710: duplicate_object
                if (
                  pgCode === '42701' ||
                  pgCode === '42P07' ||
                  pgCode === '42710' ||
                  modelErr.message?.includes('already exists')
                ) {
                  this.logger.warn(`Model ${(model as any).name} sync note: ${modelErr.message} (ignored for idempotency)`);
                } else {
                  throw modelErr;
                }
              }
            }
          } else {
            throw syncErr;
          }
        }

        if (isSqlite) {
          await this.ormService.sequelize.query("PRAGMA foreign_keys = ON;");
        }
        this.logger.log("Database schema synchronization completed successfully.");
        await this.eventService.dispatchOnSchemaUpdate();
      } catch (e: any) {
        const isSqlite = this.ormService.sequelize.getDialect() === "sqlite";
        if (isSqlite) {
          try {
            await this.ormService.sequelize.query("PRAGMA foreign_keys = ON;");
          } catch (_) {}
        }
        this.logger.error(`Database synchronization failed: ${e.message}`, e.stack);
        if (e.original) {
          this.logger.error(`Original database error: ${e.original?.message || e.original}`);
        }
        if (e.sql) {
          this.logger.error(`Failing SQL: ${e.sql}`);
        }
        throw e;
      }
    }
  }

  async createSimpleRelationship(
    entityModelMap: Map<string, any>,
    metaEntityMap: Map<string, MetaEntity>,
    metaEntity: MetaEntity,
    metaAttribute: MetaAttribute,
  ) {
    const sourceModel = entityModelMap.get(metaEntity.name) as ModelCtor;

    const targetModel = entityModelMap.get(
      metaAttribute.relationshipTarget,
    ) as ModelCtor;

    const isSelfReferencing = metaEntity.name === metaAttribute.relationshipTarget;

    switch (metaAttribute.type) {
      case AttributeType.OneToMany:
        if (isSelfReferencing) {
          const parentAttr = metaEntity.attributes.find(
            (a) => a.type === AttributeType.ManyToOne && a.relationshipTarget === metaEntity.name,
          );
          const foreignKeyName = parentAttr ? parentAttr.name + '_id' : 'parent_id';
          sourceModel.hasMany(targetModel, {
            as: metaAttribute.name,
            foreignKey: foreignKeyName,
            onDelete: 'RESTRICT',
            onUpdate: 'CASCADE',
          });
        } else {
          const targetMetaEntity = metaEntityMap.get(metaAttribute.relationshipTarget);
          const backAttr = targetMetaEntity?.attributes?.find(
            (a) => a.type === AttributeType.ManyToOne && a.relationshipTarget === metaEntity.name,
          );

          if (backAttr) {
            const foreignKeyName = backAttr.name + '_id';
            sourceModel.hasMany(targetModel, {
              as: metaAttribute.name,
              foreignKey: { name: foreignKeyName },
              onDelete: 'CASCADE',
              onUpdate: 'CASCADE',
            });
            // targetModel.belongsTo(sourceModel) is already defined by targetModel's ManyToOne attribute
          } else {
            const defaultForeignKey = Utils.underscoredIf(metaEntity.name, true) + '_id';
            sourceModel.hasMany(targetModel, {
              as: metaAttribute.name,
              foreignKey: { name: defaultForeignKey },
              onDelete: 'CASCADE',
              onUpdate: 'CASCADE',
            });
            targetModel.belongsTo(sourceModel, {
              foreignKey: { name: defaultForeignKey },
            });
          }
        }
        break;
      case AttributeType.ManyToMany: {
        const throughEntityName = metaAttribute.relationshipThrough;
        if (!throughEntityName) {
          throw new Error(
            `ManyToMany attribute ${metaEntity.name}.${metaAttribute.name} is missing relationshipThrough`,
          );
        }
        const throughModel = entityModelMap.get(throughEntityName) as ModelCtor;
        const throughMetaEntity = metaEntityMap.get(throughEntityName);
        if (!throughModel || !throughMetaEntity) {
          throw new Error(
            `Unable to find through entity ${throughEntityName} for ManyToMany attribute ${metaEntity.name}.${metaAttribute.name}`,
          );
        }

        const ownerFk = Utils.underscoredIf(metaEntity.name, true) + '_id';
        const targetAttr = throughMetaEntity.attributes?.find(
          (a) =>
            a.type === AttributeType.ManyToOne &&
            a.relationshipTarget === metaAttribute.relationshipTarget,
        );
        const targetFk = targetAttr
          ? targetAttr.name + '_id'
          : Utils.underscoredIf(metaAttribute.relationshipTarget, true) + '_id';

        sourceModel.belongsToMany(targetModel, {
          as: metaAttribute.name,
          through: {
            model: throughModel,
            unique: true,
          },
          foreignKey: { name: ownerFk },
          otherKey: { name: targetFk },
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        });
        break;
      }
      case AttributeType.OneToOne:
        sourceModel.belongsTo(targetModel, {
          as: metaAttribute.name,
          foreignKey: { name: metaAttribute.name + '_id' },
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        });
        targetModel.hasOne(sourceModel, {
          foreignKey: { name: metaAttribute.name + '_id' },
        });
        break;
      case AttributeType.ManyToOne:
        sourceModel.belongsTo(targetModel, {
          as: metaAttribute.name,
          foreignKey: { name: metaAttribute.name + '_id' },
          // don't cascade updates into target model
        });
        // targetModel doesn't care about source model
        break;
      default:
        throw new Error(
          `Attribute ${metaAttribute.name} has an unknown relationship type of ${metaAttribute.type}`,
        );
    }

    return;
  }

  async createPolyRelationship(
    entityModelMap: Map<string, any>,
    metaEntity: MetaEntity,
    metaAttribute: MetaAttribute,
  ) {
    const sourceModel = entityModelMap.get(metaEntity.name) as ModelCtor;
    const discriminator = metaAttribute.discriminator;
    if (discriminator) {
      const entityMappingList = discriminator.entityMappingList;
      for (const entityMapping of entityMappingList) {
        const targetModel = entityModelMap.get(entityMapping.metaEntityName);
        if (targetModel) {
          targetModel.belongsTo(sourceModel, {
            foreignKey: { name: metaEntity.name.toLowerCase() + '_id' },
          });
        } else {
          throw new Error(
            `Unable to find targetModel for entityMapping with name ${entityMapping.metaEntityName} while mapping attribute ${metaAttribute.name} of entity ${metaEntity.name}`,
          );
        }
      }
    } else {
      throw new Error(
        `Attribute ${metaAttribute.name} of entity ${metaEntity.name} is defined as a OneToPoly but unable to find the discriminator meta data`,
      );
    }
    return;
  }

  isSimpleRelationship(metaAttribute: MetaAttribute) {
    const relationShipTypes = [
      AttributeType.OneToMany,
      AttributeType.ManyToMany,
      AttributeType.OneToOne,
      AttributeType.ManyToOne,
    ];
    return relationShipTypes.includes(metaAttribute.type);
  }

  isPolyRelationship(metaAttribute: MetaAttribute) {
    return AttributeType.OneToPoly === metaAttribute.type;
  }

  async deleteAttribute(deleteRequest: DeleteAttributeRequest): Promise<void> {
    if (
      deleteRequest &&
      deleteRequest.metaName &&
      deleteRequest.attributeName
    ) {
      this.logger.log(`deleteAttribute(): ${JSON.stringify(deleteRequest)}`);

      if (deleteRequest.deleteAttribute || deleteRequest.deleteDatabaseCol) {
        const metaEntity = await this.findOne(deleteRequest.metaName);
        const attributeIdx = metaEntity.attributes.findIndex(
          (x) => x.name === deleteRequest.attributeName,
        );

        if (attributeIdx >= 0) {
          if (deleteRequest.deleteDatabaseCol) {
            const sql = `Alter table "${metaEntity.name}" drop column "${deleteRequest.attributeName}";`;
            await this.ormService.sequelize.query(sql);
            await this.syncMetaModelWithDatabase(false);
          }

          if (deleteRequest.deleteAttribute) {
            metaEntity.attributes.splice(attributeIdx, 1);
            await this.update(metaEntity);
          }

          this.cacheReset();

          // now reload the ORM config because model definitions may have changed
          await this.ormService.reload();
          await this.syncMetaModelWithDatabase(false); // false because we've already deleted the col here
        } else {
          // This is an important security check because it defends against the SQL injection we could
          // otherwise get above. Since the supplied name must match the MetaEntity attribute name we
          // should be ok against SQL injection.
          throw new Error(
            `Unable to find attribute ${deleteRequest.attributeName} in meta entity ${deleteRequest.metaName}`,
          );
        }
      }
      // else nothing to do so keep calm and carry on

      return;
    } else {
      throw new Error(
        `Invalid delete request of: ${JSON.stringify(deleteRequest)}`,
      );
    }
  }
}

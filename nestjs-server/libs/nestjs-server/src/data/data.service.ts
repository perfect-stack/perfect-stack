import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Entity } from '../domain/entity';
import { EntityResponse } from '../domain/response/entity.response';
import { OrmService } from '../orm/orm.service';
import { QueryRequest } from './query.request';
import {
  AttributeType,
  ComparisonOperator,
  DiscriminatorAttribute,
  EntityType,
  MetaAttribute,
  MetaEntity,
} from '../domain/meta.entity';
import { MetaEntityService } from '../meta/meta-entity/meta-entity.service';
import * as uuid from 'uuid';
import { UpdateSortIndexRequest } from './update-sort-index.request';
import { AuditAction } from '../domain/audit';
import { QueryService } from './query.service';
import { EventService } from '../event/event.service';
import { QueryTypes, Transaction, Utils } from 'sequelize';
import {MediaRepositoryService} from "../media/media-repository.service";
import {DiscriminatorService} from "./discriminator.service";
import {ValidationService} from "./validation.service";
import { LocalDate, LocalDateTime, ZoneId } from '@js-joda/core';
import '@js-joda/timezone';

const NZ_ZONE = ZoneId.of('Pacific/Auckland');

@Injectable()
export class DataService {
  private readonly logger = new Logger(DataService.name);

  constructor(
    protected readonly metaEntityService: MetaEntityService,
    protected readonly ormService: OrmService,
    protected readonly queryService: QueryService,
    protected readonly eventService: EventService,
    protected readonly discriminatorService: DiscriminatorService,
    protected readonly mediaRepositoryService: MediaRepositoryService,
    protected readonly validationService: ValidationService
  ) {}

  validateUuid(value: string) {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (!uuidRegex.test(value)) {
      throw new Error(`Invalid UUID of ${value}`);
    }
  }

  async save(entityName: string, entity: Entity): Promise<EntityResponse> {
    try {
      this.logger.log(`save(): entityName = ${entityName}, id = ${entity?.id}`);
      if (entity && entity['media_files']) {
        this.logger.log(`save(): entity has ${entity['media_files']?.length} media_files: ${JSON.stringify(entity['media_files'])}`);
      }
      const result = this.saveInTransaction(entityName, entity, null);
      return result;
    } catch (error) {
      this.logger.error(`save(): failed for ${entityName}`, error);
      throw error;
    }
  }

  async startTxn(): Promise<Transaction> {
    return this.ormService.sequelize.transaction();
  }

  async endTxn(txn: Transaction) {
    if (txn) {
      await txn.commit();
    }
  }

  async rollbackTxn(txn: Transaction) {
    if (txn) {
      await txn.rollback();
    }
  }

  async saveInTransaction(
    entityName: string,
    entity: Entity,
    txn: Transaction,
  ): Promise<EntityResponse> {
    const metaEntityMap = await this.metaEntityService.findAllMap();

    const metaEntity = metaEntityMap.get(entityName);
    if (!metaEntity) {
      throw new Error(`Unable to find MetaEntity ${entityName}`);
    }

    return await this.saveInTransactionWithMetaEntity(entityName, entity, metaEntityMap, metaEntity, txn);
  }

  async saveInTransactionWithMetaEntity(
      entityName: string,
      entity: Entity,
      metaEntityMap = new Map<string, MetaEntity>(),
      metaEntity: MetaEntity,
      txn?: Transaction,
  ): Promise<EntityResponse> {

      const validationResultMapController = await this.validationService.validate(metaEntityMap, metaEntity, entity);
      if (!validationResultMapController.hasErrors()) {
          // is there a custom save?
          let entityResponse: EntityResponse;
          if (this.eventService.hasCustomSave(entity, metaEntity)) {
              entityResponse = await this.eventService.dispatchOnCustomSave(entity, metaEntity);
          }
          else {
              entityResponse = await this.saveValidatedEntity(entity, metaEntity, metaEntityMap, txn);
          }

          await this.eventService.dispatchOnAfterSave(entity, metaEntity);

          // TODO: this doesn't bubble up validation messages from the custom save
          return {
              action: entityResponse.action,
              entity: entityResponse.entity,
              validationResults: validationResultMapController.validationResultMap,
          };
      } else {
          // dispatchOnAfterSave() is not fired, because the entity was not saved since it had errors
          return {
              action: AuditAction.None,
              entity: entity,
              validationResults: validationResultMapController.validationResultMap,
          };
      }
  }

  getSelfReferencingParentAttribute(metaEntity: MetaEntity): MetaAttribute | undefined {
    return metaEntity?.attributes?.find(
      (a) =>
        a.type === AttributeType.ManyToOne &&
        a.relationshipTarget === metaEntity.name,
    );
  }

  getTreeParentAttribute(metaEntity: MetaEntity): MetaAttribute | undefined {
    if (!metaEntity?.treeNode) {
      return undefined;
    }
    return this.getSelfReferencingParentAttribute(metaEntity);
  }

  getTreeChildrenAttribute(metaEntity: MetaEntity): MetaAttribute | undefined {
    if (!metaEntity?.treeNode) {
      return undefined;
    }
    return metaEntity?.attributes?.find(
      (a) =>
        a.type === AttributeType.OneToMany &&
        a.relationshipTarget === metaEntity.name,
    );
  }

  async validateTreeInvariants(
    entity: Entity,
    metaEntity: MetaEntity,
    txn?: Transaction,
  ): Promise<void> {
    const parentAttr = this.getSelfReferencingParentAttribute(metaEntity);
    if (!parentAttr) {
      return;
    }

    const parentFkName = parentAttr.name + "_id";
    let parentId = entity[parentFkName];
    if (
      !parentId &&
      entity[parentAttr.name] &&
      typeof entity[parentAttr.name] === "object"
    ) {
      parentId = entity[parentAttr.name].id;
    }
    if (parentId === "") {
      parentId = null;
    }
    entity[parentFkName] = parentId;

    if (parentId) {
      if (entity.id && entity.id === parentId) {
        throw new BadRequestException(`An entity cannot be its own parent.`);
      }
    }

    // Singular root and mandatory parent validation strictly apply to treeNode entities
    if (!metaEntity?.treeNode) {
      return;
    }

    const model = this.ormService.sequelize.model(metaEntity.name);

    if (!parentId) {
      // Attempting to save a root node (parent_id is null)
      const existingRoots: any[] = await model.findAll({
        where: {
          [parentFkName]: null,
        },
        transaction: txn,
      });

      const otherRoot = existingRoots.find((r) => r.id !== entity.id);
      if (otherRoot) {
        throw new BadRequestException(
          `A root entity already exists for ${metaEntity.name} (id: ${otherRoot.id}). Non-root entities must specify a parent.`,
        );
      }
    } else {
      // Non-root node must specify an existing parent
      const parentRecord = await model.findByPk(parentId, { transaction: txn });
      if (!parentRecord) {
        throw new BadRequestException(
          `Specified parent ${metaEntity.name} with id ${parentId} does not exist.`,
        );
      }

      // Cycle prevention if entity is an existing node being reparented
      if (entity.id) {
        const sql = `
          WITH RECURSIVE descendants_cte AS (
            SELECT "id"
            FROM "${metaEntity.name}"
            WHERE "${parentFkName}" = :entityId
            UNION ALL
            SELECT c."id"
            FROM "${metaEntity.name}" c
            JOIN descendants_cte d ON c."${parentFkName}" = d."id"
          )
          SELECT "id" FROM descendants_cte WHERE "id" = :parentId;
        `;
        const descendantRows: any[] = (await this.ormService.sequelize.query(
          sql,
          {
            replacements: { entityId: entity.id, parentId },
            type: QueryTypes.SELECT,
            transaction: txn,
          },
        )) as any[];

        if (descendantRows && descendantRows.length > 0) {
          throw new BadRequestException(
            `Cannot set parent to ${parentId}: cycle detected (target parent is a descendant of this node).`,
          );
        }
      }
    }
  }

  syncManyToOneAttributes(entity: any, metaEntity: MetaEntity) {
    if (!entity || !metaEntity || !metaEntity.attributes) {
      return;
    }
    for (const attr of metaEntity.attributes) {
      if (attr.type === AttributeType.ManyToOne) {
        const fkName = attr.name + '_id';
        if (entity[fkName] === '') {
          entity[fkName] = null;
        }
        if (
          (entity[fkName] === undefined || entity[fkName] === null) &&
          entity[attr.name] &&
          typeof entity[attr.name] === 'object' &&
          entity[attr.name].id
        ) {
          entity[fkName] = entity[attr.name].id;
        }
        if (
          entity[fkName] &&
          (!entity[attr.name] || typeof entity[attr.name] !== 'object')
        ) {
          entity[attr.name] = { id: entity[fkName] };
        }
      }
    }
  }

  normalizeDateTimeAttributes(entityData: any, metaEntity: MetaEntity) {
    if (!entityData || !metaEntity?.attributes) {
      return;
    }
    for (const attr of metaEntity.attributes) {
      if (attr.type !== AttributeType.DateTime) {
        continue;
      }
      const raw = entityData[attr.name];
      if (typeof raw !== 'string') {
        continue;
      }
      const trimmed = raw.trim();
      if (!trimmed) {
        continue;
      }
      try {
        if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
          entityData[attr.name] = LocalDate.parse(trimmed)
            .atStartOfDay(NZ_ZONE)
            .toInstant()
            .toString();
        } else if (
          /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)
        ) {
          entityData[attr.name] = LocalDateTime.parse(trimmed.replace(' ', 'T'))
            .atZone(NZ_ZONE)
            .toInstant()
            .toString();
        }
      } catch {
        // leave unparseable strings untouched for downstream validation/Sequelize
      }
    }
  }

  async saveValidatedEntity(
    entity: Entity,
    metaEntity: MetaEntity,
    metaEntityMap: Map<string, MetaEntity>,
    txn?: Transaction,
  ): Promise<EntityResponse> {
    await this.validateTreeInvariants(entity, metaEntity, txn);
    this.syncManyToOneAttributes(entity, metaEntity);
    const unlinkedOneToOneTargets = await this.saveOneToOneChildren(
      metaEntity,
      entity,
      metaEntityMap,
      txn,
    );

    const model = this.ormService.sequelize.model(metaEntity.name);

    // entity may arrive with or without an id, and may exist or not exist in the database
    let entityModel;
    if (entity.id) {
      this.validateUuid(entity.id);
      entityModel = await model.findByPk(entity.id, {transaction: txn});
    } else {
      entity.id = uuid.v4();
    }

    // Extract plain data in case 'entity' is a Sequelize Model instance
    const entityData = typeof (entity as any).toJSON === 'function' ? (entity as any).toJSON() : entity;
    this.normalizeDateTimeAttributes(entityData, metaEntity);

    let action;
    if (!entityModel) {
      // if entityModel was not found, or entity did not arrive with id
      action = AuditAction.Create;
      entityModel = await model.create(entityData as any, {transaction: txn});
    } else {
      // else entityModel was found
      action = AuditAction.Update;
      entityModel.set(entityData);
      await entityModel.save({transaction: txn});
    }

    await this.cleanupCollectedOneToOneTargets(
      unlinkedOneToOneTargets,
      metaEntityMap,
      txn,
    );

    // recursively save all the children (excluding the Poly ones)
    await this.saveTheChildren(metaEntityMap, metaEntity, entity, entityModel, txn);

    // recursively save all Poly relationships
    await this.saveAllPolys(metaEntityMap, metaEntity, entity);

    // Attach saved OneToOne child models to entityModel
    this.attachOneToOneModels(metaEntity, entity, entityModel);

    return {
        action: action,
        entity: entityModel,
        validationResults: null  // Bit of a hack here
    };
  }

  private attachOneToOneModels(
    metaEntity: MetaEntity,
    entity: any,
    entityModel: any,
  ): void {
    for (const attribute of metaEntity.attributes) {
      if (attribute.type === AttributeType.OneToOne && entity[attribute.name]) {
        if (!entityModel.dataValues) {
          entityModel.dataValues = {};
        }
        entityModel.dataValues[attribute.name] = entity[attribute.name];
        entityModel[attribute.name] = entity[attribute.name];
      }
    }
  }

  private hasMeaningfulOneToOneData(
    childEntity: any,
    childMetaEntity: MetaEntity,
  ): boolean {
    if (!childEntity || typeof childEntity !== 'object') {
      return false;
    }
    for (const attr of childMetaEntity.attributes || []) {
      if (attr.name === 'id') {
        continue;
      }
      if (
        attr.type === AttributeType.ManyToOne ||
        attr.type === AttributeType.OneToOne
      ) {
        const fkVal = childEntity[attr.name + '_id'];
        if (fkVal !== null && fkVal !== undefined && fkVal !== '') {
          return true;
        }
        const relVal = childEntity[attr.name];
        if (
          relVal &&
          typeof relVal === 'object' &&
          (relVal.id ||
            (attr.type === AttributeType.OneToOne && Object.keys(relVal).length > 0))
        ) {
          return true;
        }
        continue;
      }
      const val = childEntity[attr.name];
      if (val === null || val === undefined || val === '') {
        continue;
      }
      if (attr.type === AttributeType.Boolean) {
        if (val === true) {
          return true;
        }
        continue;
      }
      if (typeof val === 'object') {
        if (Object.keys(val).length > 0) {
          return true;
        }
        continue;
      }
      return true;
    }
    return false;
  }

  private async saveOneToOneChildren(
    metaEntity: MetaEntity,
    entity: Entity,
    metaEntityMap: Map<string, MetaEntity>,
    txn?: Transaction,
  ): Promise<Map<string, Set<string>>> {
    // For OneToOne relationships, the FK is on the parent, so we save non-empty children first to obtain their IDs.
    const unlinkedTargets = new Map<string, Set<string>>();

    for (const attribute of metaEntity.attributes) {
      if (attribute.type === AttributeType.OneToOne) {
        const fkName = attribute.name + '_id';
        const childEntity = entity[attribute.name] as Entity;
        const childMetaEntity = metaEntityMap.get(attribute.relationshipTarget);
        if (!childMetaEntity) {
          throw new Error(`Unable to find MetaEntity ${attribute.relationshipTarget}`);
        }

        if (childEntity) {
          const existingChildId =
            childEntity.id ||
            (entity[fkName] && entity[fkName] !== '' ? entity[fkName] : null);
          const hasData = this.hasMeaningfulOneToOneData(childEntity, childMetaEntity);

          if (!hasData) {
            entity[fkName] = null;
            entity[attribute.name] = null;
            if (existingChildId) {
              let set = unlinkedTargets.get(attribute.relationshipTarget);
              if (!set) {
                set = new Set<string>();
                unlinkedTargets.set(attribute.relationshipTarget, set);
              }
              set.add(existingChildId);
            }
            continue;
          }

          if (!childEntity.id && existingChildId) {
            childEntity.id = existingChildId;
          }

          // This is a recursive call to save the child entity.
          const { entity: savedChildEntityModel } = await this.saveValidatedEntity(
            childEntity,
            childMetaEntity,
            metaEntityMap,
            txn,
          );

          // Now that the child is saved, we have its ID. Update the parent's FK field.
          entity[fkName] = savedChildEntityModel.id;
          entity[attribute.name] = savedChildEntityModel;
        } else if (entity[fkName] === '') {
          // If there is no child entity, make sure the foreign key is set to null if it's an empty string.
          entity[fkName] = null;
        }
      }
    }

    return unlinkedTargets;
  }

  private async saveTheChildren(
    metaEntityMap: Map<string, MetaEntity>,
    parentMetaEntity: MetaEntity,
    parentEntity: Entity,
    parentEntityModel: any,
    txn?: Transaction,
  ) {
    for (const attribute of parentMetaEntity.attributes) {
      switch (attribute.type) {
        case AttributeType.OneToMany:
          if (
            attribute.relationshipTarget === parentMetaEntity.name &&
            parentMetaEntity.treeNode
          ) {
            continue;
          }
          await this.saveListOfChildren(
            metaEntityMap,
            parentEntity,
            parentEntityModel,
            parentMetaEntity,
            attribute,
            txn,
          );
          break;
        case AttributeType.ManyToMany:
          await this.saveManyToManyChildren(
            metaEntityMap,
            parentEntity,
            parentEntityModel,
            parentMetaEntity,
            attribute,
            txn,
          );
          break;
        case AttributeType.ManyToOne:
          await this.saveManyToOne(metaEntityMap, parentEntity, attribute);
          break;
        // case AttributeType.OneToPoly:
        //   await this.saveOneToPoly(parentEntity, parentMetaEntity, attribute);
        //   break;
        default:
        // Do nothing
      }
    }
  }

  private async saveAllPolys(
    metaEntityMap: Map<string, MetaEntity>,
    parentMetaEntity: MetaEntity,
    parentEntity: Entity,
  ) {
    for (const attribute of parentMetaEntity.attributes) {
      if (attribute.type === AttributeType.OneToPoly) {
        await this.saveOneToPoly(
          metaEntityMap,
          parentEntity,
          parentMetaEntity,
          attribute,
        );
      }
    }
  }

  private async saveOneToPoly(
    metaEntityMap: Map<string, MetaEntity>,
    parentEntity: Entity,
    parentMetaEntity: MetaEntity,
    attribute: MetaAttribute,
  ) {
    const discriminator = attribute.discriminator;
    if (!discriminator) {
      throw new Error(
        `Unable to find discriminator for attribute "${attribute.name}" in entity "${parentMetaEntity.name}"`,
      );
    }

    const discriminatorName = discriminator.discriminatorName;
    if (!discriminatorName) {
      `Unable to find discriminator attribute name for attribute ${attribute.name} in entity ${parentMetaEntity.name}`;
    }

    await this.deleteMissingChildrenPoly(
      parentEntity,
      parentMetaEntity,
      attribute,
      discriminator,
    );

    const discriminatorMap = await this.discriminatorService.findDiscriminatorMap(attribute)

    const listOfChildren = parentEntity[attribute.name] as [];
    for (let i = 0; i < listOfChildren.length; i++) {
      const childEntity: any = listOfChildren[i];
      const discriminatorValue = childEntity[discriminatorName + "_id"];

      if (discriminatorValue) {
        const childEntityMapping = discriminatorMap.get(discriminatorValue);

        if (childEntityMapping) {
          const childFk = parentMetaEntity.name.toLowerCase() + '_id';
          childEntity[childFk] = parentEntity.id;
          const childEntityName = childEntityMapping.metaEntityName;
          await this.saveValidatedEntity(
            childEntity,
            metaEntityMap.get(childEntityName),
            metaEntityMap,
          );
        } else {
          throw new Error(
            `Unable to find entity mapping for discriminator value ${discriminatorValue} in entity mapping of ${JSON.stringify(
              discriminator.entityMappingList,
            )}`
          );
        }
      } else {
        throw new Error(
          `Attribute ${attribute.name} in entity ${parentMetaEntity.name} has child at position ${i} that has no discriminator value for the discriminator attribute of ${discriminatorName}`,
        );
      }
    }
  }

  private async saveListOfChildren(
    metaEntityMap: Map<string, MetaEntity>,
    parentEntity: Entity,
    parentEntityModel: any,
    parentMetaEntity: MetaEntity,
    relationshipAttribute: MetaAttribute,
    txn?: Transaction,
  ) {
    const childModel = await this.ormService.sequelize.model(
      relationshipAttribute.relationshipTarget,
    );

    const isChildMediaFile =
      relationshipAttribute &&
      relationshipAttribute.relationshipTarget &&
      relationshipAttribute.relationshipTarget.endsWith('MediaFile');

    const childList = parentEntity[relationshipAttribute.name] as any[];
    if (childList) {
      this.logger.log(
        `saveListOfChildren(${relationshipAttribute.name}) with ${childList.length} items (relationshipTarget=${relationshipAttribute.relationshipTarget}, isChildMediaFile=${isChildMediaFile})`,
      );

      const existingChildren: Map<string, any> =
        await this.findExistingChildren(
          parentEntity,
          parentMetaEntity,
          relationshipAttribute,
        );

      await this.deleteMissingChildren(
        parentEntity,
        parentMetaEntity,
        relationshipAttribute,
        existingChildren,
        metaEntityMap,
        txn,
      );

      const parentModel = this.ormService.sequelize.model(parentMetaEntity.name);
      const association = parentModel?.associations?.[relationshipAttribute.name];
      const parentFkName =
        association?.foreignKey ||
        (association as any)?.foreignKeyField ||
        Utils.underscoredIf(parentMetaEntity.name, true) + "_id";

      const savedChildList: any[] = [];
      for (const nextChild of childList) {
        const childEntity = nextChild as Entity;

        const metaEntity = metaEntityMap.get(
          relationshipAttribute.relationshipTarget,
        );
        if (!metaEntity) {
          throw new Error(
            `Unable to find MetaEntity ${relationshipAttribute.relationshipTarget}`,
          );
        }

        this.syncManyToOneAttributes(childEntity, metaEntity);

        let childEntityModel = null;
        if (childEntity.id) {
          this.validateUuid(childEntity.id);
          childEntityModel = await childModel.findByPk(childEntity.id, { transaction: txn });
        } else {
          childEntity.id = uuid.v4();
        }

        // Extract plain data in case 'childEntity' is a Sequelize Model instance
        const childEntityData = typeof (childEntity as any).toJSON === 'function' ? (childEntity as any).toJSON() : childEntity;
        if (childEntityData !== childEntity) {
          this.syncManyToOneAttributes(childEntityData, metaEntity);
        }
        const unlinkedOneToOneTargets = await this.saveOneToOneChildren(
          metaEntity,
          childEntityData,
          metaEntityMap,
          txn,
        );
        if (childEntityData !== childEntity) {
          for (const attr of metaEntity.attributes || []) {
            if (attr.type === AttributeType.OneToOne) {
              childEntity[attr.name + '_id'] = childEntityData[attr.name + '_id'];
              childEntity[attr.name] = childEntityData[attr.name];
            }
          }
        }
        this.normalizeDateTimeAttributes(childEntityData, metaEntity);

        if (parentEntity.id && parentFkName) {
          if (!childEntityData[parentFkName]) {
            childEntityData[parentFkName] = parentEntity.id;
          }
          if (!childEntity[parentFkName]) {
            childEntity[parentFkName] = parentEntity.id;
          }
        }

        if (isChildMediaFile && childEntityData['path']) {
          const rawPath = childEntityData['path'];
          const cleanPath = rawPath.startsWith('/') ? rawPath.slice(1) : rawPath;
          this.logger.log(`saveListOfChildren: checking media file path: ${rawPath} (clean: ${cleanPath})`);
          if (cleanPath.startsWith('Temp/')) {
            this.logger.log(`saveListOfChildren: committing temporary media file: ${cleanPath}`);
            const committedPath = await this.mediaRepositoryService.commitFile(cleanPath);
            this.logger.log(`saveListOfChildren: committed to permanent path: ${committedPath}`);
            if (committedPath) {
              childEntity['path'] = committedPath;
              childEntityData['path'] = committedPath;
            }
          }
        }

        if (!childEntityModel) {
          this.logger.log(`saveListOfChildren: creating child record for ${relationshipAttribute.relationshipTarget} with path=${childEntityData['path']}`);
          childEntityModel = await childModel.create(childEntityData as any, { transaction: txn });
        } else {
          this.logger.log(`saveListOfChildren: updating existing child record ${childEntity.id}`);
        }

        // Hmm: this is a tricky bit of code and may not be right yet. There was a bug with Projects where it didn't
        // update the Project Team Member's Role and these next two line fixed that. Watch out for changes here in the
        // future.
        childEntityModel.set(childEntityData);
        await childEntityModel.save({ transaction: txn });

        await this.cleanupCollectedOneToOneTargets(
          unlinkedOneToOneTargets,
          metaEntityMap,
          txn,
        );

        await this.saveTheChildren(
          metaEntityMap,
          metaEntity,
          childEntity,
          childEntityModel,
          txn,
        );

        await this.addOneToManyAssociation(
          parentEntityModel,
          childEntityModel,
          relationshipAttribute,
        );

        this.attachOneToOneModels(metaEntity, childEntityData, childEntityModel);

        savedChildList.push(childEntityModel);
      }

      if (parentEntityModel) {
        if (!parentEntityModel.dataValues) {
          parentEntityModel.dataValues = {};
        }
        parentEntityModel.dataValues[relationshipAttribute.name] = savedChildList;
        parentEntityModel[relationshipAttribute.name] = savedChildList;
      }
    }
  }

  private resolveManyToManyContext(
    parentMetaEntity: MetaEntity,
    relationshipAttribute: MetaAttribute,
    metaEntityMap: Map<string, MetaEntity>,
  ) {
    const throughEntityName = relationshipAttribute.relationshipThrough;
    if (!throughEntityName) {
      throw new Error(
        `ManyToMany attribute ${parentMetaEntity.name}.${relationshipAttribute.name} is missing relationshipThrough`,
      );
    }

    const throughMetaEntity = metaEntityMap.get(throughEntityName);
    const targetMetaEntity = metaEntityMap.get(relationshipAttribute.relationshipTarget);
    if (!throughMetaEntity || !targetMetaEntity) {
      throw new Error(
        `Unable to resolve through (${throughEntityName}) or target (${relationshipAttribute.relationshipTarget}) MetaEntity for ${parentMetaEntity.name}.${relationshipAttribute.name}`,
      );
    }

    const parentModel = this.ormService.sequelize.model(parentMetaEntity.name);
    const throughModel = this.ormService.sequelize.model(throughEntityName);
    const targetModel = this.ormService.sequelize.model(relationshipAttribute.relationshipTarget);
    const association = parentModel?.associations?.[relationshipAttribute.name] as any;

    const ownerFk =
      association?.foreignKey ||
      Utils.underscoredIf(parentMetaEntity.name, true) + '_id';

    const targetAttr = throughMetaEntity.attributes?.find(
      (a) =>
        a.type === AttributeType.ManyToOne &&
        a.relationshipTarget === relationshipAttribute.relationshipTarget,
    );
    const targetFk =
      association?.otherKey ||
      (targetAttr
        ? targetAttr.name + '_id'
        : Utils.underscoredIf(relationshipAttribute.relationshipTarget, true) + '_id');

    return {
      throughEntityName,
      throughMetaEntity,
      throughModel,
      targetMetaEntity,
      targetModel,
      ownerFk,
      targetFk,
    };
  }

  private async saveManyToManyChildren(
    metaEntityMap: Map<string, MetaEntity>,
    parentEntity: Entity,
    parentEntityModel: any,
    parentMetaEntity: MetaEntity,
    relationshipAttribute: MetaAttribute,
    txn?: Transaction,
  ) {
    const childList = parentEntity[relationshipAttribute.name] as any[];
    if (!Array.isArray(childList)) {
      return;
    }

    const {
      throughEntityName,
      throughMetaEntity,
      throughModel,
      targetMetaEntity,
      targetModel,
      ownerFk,
      targetFk,
    } = this.resolveManyToManyContext(
      parentMetaEntity,
      relationshipAttribute,
      metaEntityMap,
    );

    const existingLinks: any[] = await throughModel.findAll({
      where: { [ownerFk]: parentEntity.id },
      transaction: txn,
    });
    const existingLinksByTargetId = new Map<string, any>();
    for (const link of existingLinks) {
      const targetId = link.get(targetFk) as string;
      if (targetId) {
        existingLinksByTargetId.set(targetId, link);
      }
    }

    const allowedThroughFields = (throughMetaEntity.attributes || [])
      .map((a) =>
        a.type === AttributeType.ManyToOne || a.type === AttributeType.OneToOne
          ? `${a.name}_id`
          : a.name,
      )
      .filter(
        (name) =>
          name !== 'id' &&
          name !== ownerFk &&
          name !== targetFk &&
          name !== 'created_at' &&
          name !== 'updated_at',
      );

    const incomingTargetIds = new Set<string>();
    const savedTargetModels: any[] = [];

    for (const nextChild of childList) {
      const rawData =
        typeof (nextChild as any)?.toJSON === 'function'
          ? (nextChild as any).toJSON()
          : { ...nextChild };
      const incomingLink = rawData._link || rawData[throughEntityName];
      delete rawData._link;
      delete rawData[throughEntityName];

      // Commit Temp/ uploads for s3_arn or legacy path
      for (const keyField of ['s3_arn', 'path']) {
        const rawKey = rawData[keyField];
        if (typeof rawKey === 'string') {
          const cleanKey = rawKey.trim().replace(/^\/+/, '');
          if (cleanKey.startsWith('Temp/')) {
            this.logger.log(`saveManyToManyChildren: committing temporary media file: ${cleanKey}`);
            const committedPath = await this.mediaRepositoryService.commitFile(cleanKey);
            if (committedPath) {
              rawData[keyField] = committedPath;
              if (nextChild && typeof nextChild === 'object') {
                (nextChild as any)[keyField] = committedPath;
              }
            }
          }
        }
      }

      this.syncManyToOneAttributes(rawData, targetMetaEntity);
      this.normalizeDateTimeAttributes(rawData, targetMetaEntity);

      let targetEntityModel = null;
      if (rawData.id) {
        this.validateUuid(rawData.id);
        targetEntityModel = await targetModel.findByPk(rawData.id, {
          transaction: txn,
        });
      } else {
        rawData.id = uuid.v4();
        if (nextChild && typeof nextChild === 'object') {
          (nextChild as any).id = rawData.id;
        }
      }

      if (!targetEntityModel) {
        targetEntityModel = await targetModel.create(rawData as any, {
          transaction: txn,
        });
      } else {
        targetEntityModel.set(rawData);
        await targetEntityModel.save({ transaction: txn });
      }

      // IMPORTANT: Stop save traversal at Media (or relationshipTarget) — do NOT recurse further!

      incomingTargetIds.add(targetEntityModel.id);

      const linkUpdateData: Record<string, any> = {};
      if (incomingLink && typeof incomingLink === 'object') {
        for (const fieldName of allowedThroughFields) {
          if (Object.prototype.hasOwnProperty.call(incomingLink, fieldName)) {
            linkUpdateData[fieldName] = incomingLink[fieldName];
          }
        }
      }

      const existingLink = existingLinksByTargetId.get(targetEntityModel.id);
      if (existingLink) {
        if (Object.keys(linkUpdateData).length > 0) {
          existingLink.set(linkUpdateData);
          await existingLink.save({ transaction: txn });
        }
      } else {
        await throughModel.create(
          {
            id: uuid.v4(),
            [ownerFk]: parentEntity.id,
            [targetFk]: targetEntityModel.id,
            ...linkUpdateData,
          } as any,
          { transaction: txn },
        );
      }

      savedTargetModels.push(targetEntityModel);
    }

    const unlinkedTargetIds: string[] = [];
    for (const [targetId, existingLink] of existingLinksByTargetId.entries()) {
      if (!incomingTargetIds.has(targetId)) {
        await existingLink.destroy({ transaction: txn });
        unlinkedTargetIds.push(targetId);
      }
    }

    await this.cleanupUnreferencedTargetEntities(
      relationshipAttribute.relationshipTarget,
      unlinkedTargetIds,
      metaEntityMap,
      txn,
    );

    if (parentEntityModel) {
      if (!parentEntityModel.dataValues) {
        parentEntityModel.dataValues = {};
      }
      parentEntityModel.dataValues[relationshipAttribute.name] = savedTargetModels;
      parentEntityModel[relationshipAttribute.name] = savedTargetModels;
    }
  }

  private async cleanupUnreferencedTargetEntities(
    targetEntityName: string,
    candidateIds: string[],
    metaEntityMap: Map<string, MetaEntity>,
    txn?: Transaction,
  ): Promise<void> {
    if (targetEntityName !== 'Media') {
      return;
    }

    const uniqueIds = Array.from(new Set(candidateIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      return;
    }

    const targetModel = this.ormService.sequelize.model(targetEntityName);
    if (!targetModel) {
      return;
    }

    const manyToManySources: { throughEntityName: string; targetFk: string }[] = [];
    const seenThroughKeys = new Set<string>();
    const countedThroughEntities = new Set<string>();

    for (const me of metaEntityMap.values()) {
      if (me.type !== EntityType.Database || !me.attributes) {
        continue;
      }
      for (const attr of me.attributes) {
        if (
          attr.type === AttributeType.ManyToMany &&
          attr.relationshipTarget === targetEntityName &&
          attr.relationshipThrough
        ) {
          const throughMeta = metaEntityMap.get(attr.relationshipThrough);
          const targetAttr = throughMeta?.attributes?.find(
            (a) =>
              a.type === AttributeType.ManyToOne &&
              a.relationshipTarget === targetEntityName,
          );
          const targetFk = targetAttr
            ? targetAttr.name + '_id'
            : Utils.underscoredIf(targetEntityName, true) + '_id';
          const key = `${attr.relationshipThrough}:${targetFk}`;
          if (!seenThroughKeys.has(key)) {
            seenThroughKeys.add(key);
            countedThroughEntities.add(attr.relationshipThrough);
            manyToManySources.push({
              throughEntityName: attr.relationshipThrough,
              targetFk,
            });
          }
        }
      }
    }

    const directFkSources: { entityName: string; fkName: string }[] = [];
    for (const me of metaEntityMap.values()) {
      if (
        me.type !== EntityType.Database ||
        countedThroughEntities.has(me.name) ||
        !me.attributes
      ) {
        continue;
      }
      for (const attr of me.attributes) {
        if (
          (attr.type === AttributeType.ManyToOne ||
            attr.type === AttributeType.OneToOne) &&
          attr.relationshipTarget === targetEntityName
        ) {
          directFkSources.push({
            entityName: me.name,
            fkName: `${attr.name}_id`,
          });
        }
      }
    }

    for (const targetId of uniqueIds) {
      const targetRow = await targetModel.findByPk(targetId, { transaction: txn });
      if (!targetRow) {
        continue;
      }

      const deleteWhenUnlinked = targetRow.get('delete_when_unlinked') === true;
      if (!deleteWhenUnlinked) {
        continue;
      }

      // Phase 1 compatibility: retain Media still owned directly via event_id
      if (targetRow.get('event_id') != null) {
        continue;
      }

      let hasRemainingReference = false;
      for (const source of manyToManySources) {
        if (!this.ormService.sequelize.isDefined(source.throughEntityName)) {
          continue;
        }
        const throughModel = this.ormService.sequelize.model(source.throughEntityName);
        const count = await throughModel.count({
          where: { [source.targetFk]: targetId },
          transaction: txn,
        });
        if (count > 0) {
          hasRemainingReference = true;
          break;
        }
      }

      if (!hasRemainingReference) {
        for (const source of directFkSources) {
          if (!this.ormService.sequelize.isDefined(source.entityName)) {
            continue;
          }
          const refModel = this.ormService.sequelize.model(source.entityName);
          const count = await refModel.count({
            where: { [source.fkName]: targetId },
            transaction: txn,
          });
          if (count > 0) {
            hasRemainingReference = true;
            break;
          }
        }
      }

      if (!hasRemainingReference) {
        const fileKey = (targetRow.get('s3_arn') || targetRow.get('path')) as string;
        await targetRow.destroy({ transaction: txn });
        if (fileKey) {
          this.logger.log(`Deleting unreferenced media file: ${fileKey}`);
          await this.mediaRepositoryService.deleteFile(fileKey);
        }
      }
    }
  }

  private async collectManyToManyTargetIdsForDestroy(
    entityName: string,
    ids: string[],
    metaEntityMap: Map<string, MetaEntity>,
    resultMap: Map<string, Set<string>> = new Map(),
    visited: Set<string> = new Set(),
  ): Promise<Map<string, Set<string>>> {
    if (!ids || ids.length === 0) {
      return resultMap;
    }
    const metaEntity = metaEntityMap.get(entityName);
    if (!metaEntity?.attributes) {
      return resultMap;
    }

    const parentModel = this.ormService.sequelize.model(entityName);

    for (const attr of metaEntity.attributes) {
      if (
        attr.type === AttributeType.ManyToMany &&
        attr.relationshipTarget === 'Media' &&
        attr.relationshipThrough
      ) {
        const { throughModel, ownerFk, targetFk } = this.resolveManyToManyContext(
          metaEntity,
          attr,
          metaEntityMap,
        );
        const rows = await throughModel.findAll({
          attributes: [targetFk],
          where: { [ownerFk]: ids },
        });
        let targetSet = resultMap.get(attr.relationshipTarget);
        if (!targetSet) {
          targetSet = new Set<string>();
          resultMap.set(attr.relationshipTarget, targetSet);
        }
        for (const row of rows) {
          const targetId = row.get(targetFk) as string;
          if (targetId) {
            targetSet.add(targetId);
          }
        }
      } else if (attr.type === AttributeType.OneToMany && attr.relationshipTarget) {
        const edgeKey = `${entityName}.${attr.name}->${attr.relationshipTarget}`;
        if (visited.has(edgeKey)) {
          continue;
        }
        visited.add(edgeKey);

        if (!this.ormService.sequelize.isDefined(attr.relationshipTarget)) {
          continue;
        }
        const childModel = this.ormService.sequelize.model(attr.relationshipTarget);
        const association = parentModel?.associations?.[attr.name];
        const childFk =
          association?.foreignKey ||
          (association as any)?.foreignKeyField ||
          Utils.underscoredIf(entityName, true) + '_id';

        const childRows = await childModel.findAll({
          attributes: ['id'],
          where: { [childFk]: ids },
        });
        const childIds = childRows
          .map((r: any) => r.get('id') as string)
          .filter(Boolean);
        if (childIds.length > 0) {
          await this.collectManyToManyTargetIdsForDestroy(
            attr.relationshipTarget,
            childIds,
            metaEntityMap,
            resultMap,
            visited,
          );
        }
      }
    }

    return resultMap;
  }

  private async collectOneToOneTargetIdsForDestroy(
    entityName: string,
    ids: string[],
    metaEntityMap: Map<string, MetaEntity>,
    resultMap: Map<string, Set<string>> = new Map(),
    visited: Set<string> = new Set(),
  ): Promise<Map<string, Set<string>>> {
    if (!ids || ids.length === 0) {
      return resultMap;
    }
    const metaEntity = metaEntityMap.get(entityName);
    if (!metaEntity?.attributes || !this.ormService.sequelize.isDefined(entityName)) {
      return resultMap;
    }

    const parentModel = this.ormService.sequelize.model(entityName);
    const oneToOneAttrs = metaEntity.attributes.filter(
      (a) => a.type === AttributeType.OneToOne && a.relationshipTarget,
    );

    if (oneToOneAttrs.length > 0) {
      const fkNames = oneToOneAttrs.map((a) => `${a.name}_id`);
      const rows = await parentModel.findAll({
        attributes: fkNames,
        where: { id: ids },
      });
      for (const row of rows) {
        for (const attr of oneToOneAttrs) {
          const targetId = row.get(`${attr.name}_id`) as string;
          if (targetId) {
            let targetSet = resultMap.get(attr.relationshipTarget);
            if (!targetSet) {
              targetSet = new Set<string>();
              resultMap.set(attr.relationshipTarget, targetSet);
            }
            targetSet.add(targetId);
          }
        }
      }
    }

    for (const attr of metaEntity.attributes) {
      if (attr.type === AttributeType.OneToMany && attr.relationshipTarget) {
        const edgeKey = `${entityName}.${attr.name}->${attr.relationshipTarget}`;
        if (visited.has(edgeKey)) {
          continue;
        }
        visited.add(edgeKey);

        if (!this.ormService.sequelize.isDefined(attr.relationshipTarget)) {
          continue;
        }
        const childModel = this.ormService.sequelize.model(attr.relationshipTarget);
        const association = parentModel?.associations?.[attr.name];
        const childFk =
          association?.foreignKey ||
          (association as any)?.foreignKeyField ||
          Utils.underscoredIf(entityName, true) + '_id';

        const childRows = await childModel.findAll({
          attributes: ['id'],
          where: { [childFk]: ids },
        });
        const childIds = childRows
          .map((r: any) => r.get('id') as string)
          .filter(Boolean);
        if (childIds.length > 0) {
          await this.collectOneToOneTargetIdsForDestroy(
            attr.relationshipTarget,
            childIds,
            metaEntityMap,
            resultMap,
            visited,
          );
        }
      }
    }

    return resultMap;
  }

  private async cleanupCollectedOneToOneTargets(
    targetMap: Map<string, Set<string>>,
    metaEntityMap: Map<string, MetaEntity>,
    txn?: Transaction,
  ): Promise<void> {
    if (!targetMap || targetMap.size === 0) {
      return;
    }
    for (const [targetEntityName, targetIds] of targetMap.entries()) {
      await this.cleanupUnreferencedOneToOneTargets(
        targetEntityName,
        Array.from(targetIds),
        metaEntityMap,
        txn,
      );
    }
  }

  private async cleanupUnreferencedOneToOneTargets(
    targetEntityName: string,
    candidateIds: string[],
    metaEntityMap: Map<string, MetaEntity>,
    txn?: Transaction,
  ): Promise<void> {
    if (!candidateIds || candidateIds.length === 0) {
      return;
    }
    if (!this.ormService.sequelize.isDefined(targetEntityName)) {
      return;
    }

    const targetModel = this.ormService.sequelize.model(targetEntityName);
    const uniqueIds = Array.from(new Set(candidateIds.filter(Boolean)));
    const referencingSources: { entityName: string; fkName: string }[] = [];

    for (const me of metaEntityMap.values()) {
      if (me.type !== EntityType.Database || !me.attributes) {
        continue;
      }
      for (const attr of me.attributes) {
        if (
          (attr.type === AttributeType.ManyToOne ||
            attr.type === AttributeType.OneToOne) &&
          attr.relationshipTarget === targetEntityName
        ) {
          referencingSources.push({
            entityName: me.name,
            fkName: `${attr.name}_id`,
          });
        }
      }
    }

    for (const targetId of uniqueIds) {
      let hasRemainingReference = false;
      for (const source of referencingSources) {
        if (!this.ormService.sequelize.isDefined(source.entityName)) {
          continue;
        }
        const refModel = this.ormService.sequelize.model(source.entityName);
        const count = await refModel.count({
          where: { [source.fkName]: targetId },
          transaction: txn,
        });
        if (count > 0) {
          hasRemainingReference = true;
          break;
        }
      }

      if (!hasRemainingReference) {
        await targetModel.destroy({
          where: { id: targetId },
          transaction: txn,
        });
      }
    }
  }

  private capitalizeFirstLetter(relationshipName: string): string {
    return relationshipName.charAt(0).toUpperCase() + relationshipName.slice(1);
  }

  private async addOneToManyAssociation(
    parentModel: any,
    childModel: any,
    attribute: MetaAttribute,
  ) {
    const fnName = `add${this.capitalizeFirstLetter(attribute.name)}`;
    if (parentModel && typeof parentModel[fnName] === 'function') {
      await parentModel[fnName](childModel);
    }
  }

  private async findExistingChildren(
    parentEntity: Entity,
    parentMetaEntity: MetaEntity,
    relationshipAttribute: MetaAttribute,
  ): Promise<Map<string, any>> {
    const parentModel = this.ormService.sequelize.model(parentMetaEntity.name);
    const association = parentModel?.associations?.[relationshipAttribute.name];

    let foreignKeyName =
      association?.foreignKey || (association as any)?.foreignKeyField;

    if (!foreignKeyName && this.ormService.sequelize.isDefined(relationshipAttribute.relationshipTarget)) {
      const childModel = this.ormService.sequelize.model(
        relationshipAttribute.relationshipTarget,
      );
      const candidateFkNames = [
        Utils.underscoredIf(parentMetaEntity.name, true) + '_id',
        parentMetaEntity.name.toLowerCase() + '_id',
        parentMetaEntity.name + 'Id',
        parentMetaEntity.name.charAt(0).toLowerCase() + parentMetaEntity.name.slice(1) + 'Id',
      ];
      if (childModel && (childModel as any).rawAttributes) {
        for (const cand of candidateFkNames) {
          if ((childModel as any).rawAttributes[cand]) {
            foreignKeyName = cand;
            break;
          }
        }
      }
    }

    if (!foreignKeyName) {
      foreignKeyName = Utils.underscoredIf(parentMetaEntity.name, true) + '_id';
    }

    // create a criteria search that will look for the children of this entity
    const queryRequest = new QueryRequest();
    queryRequest.metaEntityName = relationshipAttribute.relationshipTarget;
    queryRequest.criteria = [
      {
        name: foreignKeyName,
        attributeType: AttributeType.Identifier,
        operator: ComparisonOperator.Equals,
        value: parentEntity.id,
      },
    ];

    // execute the search and get a list of children back
    const childListResults = await this.queryService.findByCriteria(
      queryRequest,
    );

    // convert into a map for later consumption
    const childrenMap = new Map<string, any>();
    childListResults.resultList.forEach((e) => childrenMap.set(e.id, e));

    return childrenMap;
  }

  private async deleteMissingChildren(
    parentEntity: Entity,
    parentMetaEntity: MetaEntity,
    relationshipAttribute: MetaAttribute,
    existingChildren: Map<string, any>,
    metaEntityMap?: Map<string, MetaEntity>,
    txn?: Transaction,
  ) {

    const isChildMediaFile = relationshipAttribute && relationshipAttribute.relationshipTarget && relationshipAttribute.relationshipTarget.endsWith("MediaFile");
    const resolvedMetaMap = metaEntityMap || (await this.metaEntityService.findAllMap());

    // for each existing child, if it doesn't exist in the new parent's list of child then we now need to delete it from the database and the map
    const incomingChildList = parentEntity[relationshipAttribute.name] as any[];
    for (const childKey of existingChildren.keys()) {
      const incomingChild = incomingChildList.find((x) => x.id === childKey);
      if (!incomingChild) {
        const existingChild = existingChildren.get(childKey);
        existingChildren.delete(childKey);

        const candidateTargets = await this.collectManyToManyTargetIdsForDestroy(
          relationshipAttribute.relationshipTarget,
          [existingChild.id],
          resolvedMetaMap,
        );
        const candidateOneToOneTargets = await this.collectOneToOneTargetIdsForDestroy(
          relationshipAttribute.relationshipTarget,
          [existingChild.id],
          resolvedMetaMap,
        );

        await existingChild.destroy({ transaction: txn });

        for (const [targetEntityName, targetIds] of candidateTargets.entries()) {
          await this.cleanupUnreferencedTargetEntities(
            targetEntityName,
            Array.from(targetIds),
            resolvedMetaMap,
            txn,
          );
        }
        await this.cleanupCollectedOneToOneTargets(
          candidateOneToOneTargets,
          resolvedMetaMap,
          txn,
        );

        if(isChildMediaFile) {
          this.logger.warn(`Delete media file: ${existingChild['path']}`);
          await this.mediaRepositoryService.deleteFile(existingChild['path']);
        }
      }
    }
  }

  private async deleteMissingChildrenPoly(
    parentEntity: Entity,
    parentMetaEntity: MetaEntity,
    relationshipAttribute: MetaAttribute,
    discriminator: DiscriminatorAttribute,
  ) {
    let childList = parentEntity[relationshipAttribute.name] as any[];
    if (!childList) {
      childList = []; // Even if there are no children now, we still need to check the database
    }

    // query the database for every entity mapping
    for (const nextEntityMapping of discriminator.entityMappingList) {
      // create a criteria search that will look for the children in this entityMapping that belong to the parent
      const queryRequest = new QueryRequest();
      queryRequest.metaEntityName = nextEntityMapping.metaEntityName;
      queryRequest.criteria = [
        {
          name: parentMetaEntity.name.toLowerCase() + '_id',
          attributeType: AttributeType.Identifier,
          operator: ComparisonOperator.Equals,
          value: parentEntity.id,
        },
      ];

      // execute the search and get a list of children back
      const existingChildListResponse = await this.queryService.findByCriteria(
        queryRequest,
      );
      const existingChildList = existingChildListResponse.resultList;

      // check if any of the entities found still exist in the relationship
      for (const nextExistingChild of existingChildList) {
        const childFound =
          childList.find((x) => x.id === nextExistingChild.id) >= 0;

        // if not found in the current parent object graph then delete the child so the database matches the new parent
        if (!childFound) {
          await this.destroy(
            nextEntityMapping.metaEntityName,
            nextExistingChild.id,
          );
        }
      }
    }
  }

  private async saveManyToOne(
    metaEntityMap: Map<string, MetaEntity>,
    parentEntity: Entity,
    relationshipAttribute: MetaAttribute,
  ) {
    if (parentEntity[relationshipAttribute.name + '_id'] === '') {
      parentEntity[relationshipAttribute.name + '_id'] = null;
    }
  }

  archive(entityName: string, id: string): Promise<void> {
    return;
  }

  purge(): Promise<void> {
    return;
  }

  /**
   * Some data entities support the idea of human defined sort order. This is a feature where the user can have control
   * over the sorting order of an entity. This needs a numerical attribute called "sort_index" to be added to the entity
   * at which point the system can then use this value to determine the displayed order of a list of entities.
   *
   * This is used mostly by "Reference" data to control the order of these entities in dropdown lists.
   *
   * To update the sort_index value an operation needs to be performed on the server because that's the only place
   * where we can safely read and update the value from within a transaction.
   */
  async updateSortIndex(
    updateSortIndexRequest: UpdateSortIndexRequest,
  ): Promise<void> {
    // read all of this type of entity into memory
    const queryResponse = await this.queryService.findAll(
      updateSortIndexRequest.metaName,
    );
    const entityList = queryResponse.resultList;
    entityList.sort((a, b) => {
      // TODO: probably should define an interface here and also check incoming entity
      const aSortable = a as any;
      const bSortable = b as any;
      return aSortable.sort_index - bSortable.sort_index;
    });

    // verify that the current order is correct and throw error if not
    for (let i = 0; i < entityList.length; i++) {
      const nextEntity = entityList[i] as any; // TODO: see sortable interface comment above
      if (nextEntity.sort_index !== i) {
        // Hopefully this error state never occurs. If it does it might be possible to just have a correction function
        // that sweeps through and changes the sort_index of every row, but don't want to write that until we know
        // why the application is getting into that state to start with.
        throw new Error(
          `The meta entity type of ${updateSortIndexRequest.metaName} is not in the expected sort order, please correct database state before attempting to use this function`,
        );
      }
    }

    // find the requested entity id
    const sourceIdx = entityList.findIndex(
      (x) => x.id === updateSortIndexRequest.id,
    );

    if (sourceIdx < 0) {
      throw new Error(
        `Entity not found error. Unable to find entity ${updateSortIndexRequest.id} of type ${updateSortIndexRequest.metaName}`,
      );
    }

    // calculate the new position
    const targetIdx = sourceIdx + updateSortIndexRequest.direction;

    // is the new position within the array or out of bounds
    if (targetIdx >= 0 || targetIdx <= entityList.length - 1) {
      // if inside do the swap in the direction required

      // find the entities
      const sourceEntity = entityList[sourceIdx] as any;
      const targetEntity = entityList[targetIdx] as any;

      // swap the selected entity with the target entity
      const tempIdx = targetEntity.sort_index;
      targetEntity.sort_index = sourceEntity.sort_index;
      sourceEntity.sort_index = tempIdx;

      // save both
      this.logger.log(
        `Updating sourceEntity ${sourceEntity.name} to ${sourceEntity.sort_index} and targetEntity ${targetEntity.name} to ${targetEntity.sort_index}`,
      );

      // These entities have just been loaded, we can call save() on them directly
      await sourceEntity.save();
      await targetEntity.save();
    } else {
      // Do nothing but don't fail, sorting may silently bump against the ends of the array
    }
  }

  /**
   * Atomically reorder a list of entities by their IDs, updating their sort_index in sequential order (0, 1, 2...)
   * inside a single database transaction.
   */
  async reorder(entityName: string, orderedIds: string[]): Promise<void> {
    if (!orderedIds || orderedIds.length === 0) {
      return;
    }
    const metaEntity = await this.metaEntityService.findOne(entityName);
    if (!metaEntity) {
      throw new BadRequestException(`Unknown entity type: ${entityName}`);
    }
    const model = this.ormService.sequelize.model(entityName);
    if (!model) {
      throw new BadRequestException(`Unknown entity model: ${entityName}`);
    }

    const sortAttr = metaEntity.attributes.find(
      (a) => a.name === 'sort_index' || a.name === 'order_index',
    );
    const sortField = sortAttr ? sortAttr.name : 'sort_index';

    const txn = await this.startTxn();
    try {
      for (let i = 0; i < orderedIds.length; i++) {
        const id = orderedIds[i];
        await model.update(
          { [sortField]: i },
          {
            where: { id },
            transaction: txn,
          },
        );
      }
      await this.endTxn(txn);
    } catch (err) {
      await this.rollbackTxn(txn);
      this.logger.error(`Failed to reorder ${entityName}`, err);
      throw err;
    }
  }

  async destroy(entityName: string, id: string) {
    const destroyCheckOk = await this.destroyCheck(entityName, id);
    if (destroyCheckOk) {
      const metaEntityMap = await this.metaEntityService.findAllMap();
      const candidateTargets = await this.collectManyToManyTargetIdsForDestroy(
        entityName,
        [id],
        metaEntityMap,
      );
      const candidateOneToOneTargets = await this.collectOneToOneTargetIdsForDestroy(
        entityName,
        [id],
        metaEntityMap,
      );

      const model = this.ormService.sequelize.model(entityName);
      const result = await model.destroy({
        where: {
          id: id,
        },
      });

      for (const [targetEntityName, targetIds] of candidateTargets.entries()) {
        await this.cleanupUnreferencedTargetEntities(
          targetEntityName,
          Array.from(targetIds),
          metaEntityMap,
        );
      }
      await this.cleanupCollectedOneToOneTargets(
        candidateOneToOneTargets,
        metaEntityMap,
      );

      return result;
    } else {
      throw new BadRequestException(
        `Unable to destroy ${entityName} (${id}) since there are related entities or child nodes`,
      );
    }
  }

  async destroyCheck(entityName: string, id: string) {
    this.logger.log(`Destroy check for ${entityName}: ${id}`);

    // Check if this entity is a tree entity and has child nodes (leaf-only deletion rule)
    const metaEntity = await this.metaEntityService.findOne(entityName);
    const parentAttr = this.getTreeParentAttribute(metaEntity);
    if (parentAttr) {
      const parentFkName = parentAttr.name + "_id";
      const model = this.ormService.sequelize.model(entityName);
      const childCount = await model.count({
        where: {
          [parentFkName]: id,
        },
      });
      if (childCount > 0) {
        this.logger.log(
          `Destroy check failed for tree node ${entityName} (${id}): node has ${childCount} child nodes`,
        );
        return false;
      }
    }

    // find all entities that have a relationship to this entity
    const relatedEntities = await this.findRelatedEntities(entityName);

    // query each type entity to see if any of them are pointing to the entity we want to delete
    let hasRelationships = false;
    for (const nextEntity of relatedEntities) {
      this.logger.log(`Destroy check checking relationship ${nextEntity.name}`);
      if (await this.hasRelationships(nextEntity, entityName, id)) {
        hasRelationships = true;
        break;
      }
    }

    this.logger.log(
      `Destroy check says destroy allowed is ${!hasRelationships}`,
    );

    // entity instance can be destroyed if is has no relationships
    return !hasRelationships;
  }

  private async findRelatedEntities(entityName: string): Promise<MetaEntity[]> {
    let entityList = await this.metaEntityService.findAll();
    entityList = entityList.filter((s) => {
      let hasRelationship = false;
      if (s.type === EntityType.Database) {
        for (const attribute of s.attributes) {
          if (
            attribute.relationshipTarget === entityName &&
            (attribute.type === AttributeType.ManyToOne ||
              attribute.type === AttributeType.OneToOne)
          ) {
            hasRelationship = true;
            break;
          }
        }
      }
      return hasRelationship;
    });

    return entityList;
  }

  private async hasRelationships(
    fromMetaEntity: MetaEntity,
    toTargetEntityName: string,
    id: string,
  ): Promise<boolean> {
    const fkAttributes = fromMetaEntity.attributes.filter(
      (a) =>
        a.relationshipTarget === toTargetEntityName &&
        (a.type === AttributeType.ManyToOne ||
          a.type === AttributeType.OneToOne),
    );

    if (fkAttributes.length === 0) {
      return false;
    }

    for (const attr of fkAttributes) {
      const queryRequest = new QueryRequest();
      queryRequest.metaEntityName = fromMetaEntity.name;
      queryRequest.criteria = [
        {
          name: `${attr.name}_id`,
          attributeType: attr.type,
          operator: ComparisonOperator.Equals,
          value: id,
        },
      ];

      const queryResponse = await this.queryService.findByCriteria(queryRequest);
      if (queryResponse.totalCount > 0) {
        this.logger.log(
          `Destroy check hasRelationships() from ${fromMetaEntity.name}.${attr.name} to ${toTargetEntityName} for ${id} is true`,
        );
        return true;
      }
    }

    this.logger.log(
      `Destroy check hasRelationships() from ${fromMetaEntity.name} to ${toTargetEntityName} for ${id} is false`,
    );

    return false;
  }

  truncateTable(tableName: string) {
    return this.ormService.sequelize.query(`TRUNCATE TABLE "${tableName}" CASCADE;`);
  }
}

import {Injectable} from '@angular/core';
import {MetaPage} from '../../../domain/meta.page';
import {AttributeType, MetaAttribute, MetaEntity, VisibilityType} from '../../../domain/meta.entity';
import {Entity} from '../../../domain/entity';
import {AbstractControl, UntypedFormControl, UntypedFormGroup, ValidationErrors, ValidatorFn, Validators} from '@angular/forms';
import {FormArrayWithAttribute, FormControlWithAttribute} from './form.service';
import {ResultType, RuleType} from '../../../domain/meta.rule';
import {isGeometryPolygon, isValidGeoJsonPoint} from '../../controller/layout/tool-view/map-tool/map.service';

@Injectable({
  providedIn: 'root'
})
export class FormGroupService {

  constructor() { }


  createFormGroup(mode: string,
                  metaEntityName: string,
                  metaPageMap: Map<string, MetaPage>,
                  metaEntityMap: Map<string, MetaEntity>,
                  entity: Entity | null,
                  recursive = true,
                  suppressValidators= false
  ) {
    const formGroup = new UntypedFormGroup({});

    const metaEntity = metaEntityMap.get(metaEntityName);
    if (!metaEntity) {
      throw new Error(`Unable to find template MetaEntity of ${metaEntityName}`);
    }

    // loop through all MetaAttributes and add FormControls for each attribute
    for (const nextAttribute of metaEntity.attributes) {
      let abstractControl: AbstractControl | null = null; // might be a FormGroup, FormArray or a FormControl

      switch (nextAttribute.type) {
        case AttributeType.OneToMany:
        case AttributeType.ManyToMany:
          abstractControl = this.formControlForOneToMany(nextAttribute, mode, metaEntityName, metaPageMap, metaEntityMap, entity);
          break;
        case AttributeType.OneToPoly:
          abstractControl = this.formControlForOneToPoly(nextAttribute, mode, metaPageMap, metaEntityMap, entity);
          break;
        case AttributeType.ManyToOne:
          // This one is a bit different since it needs to use a different name. Could be refactored, but the structure
          // of the method would need to be flexible about the name of the control and delegate that responsibility.
          const manyToOneControlName = (nextAttribute.name + '_id').toLowerCase();

          // Important: need to make sure initial state is null, otherwise server attempts to create a relationship to an entity with a '' id.
          const formControl = new FormControlWithAttribute(null);
          formControl.attribute = nextAttribute;
          if(nextAttribute.visibility === VisibilityType.Required) {
            this.addValidators(formControl, Validators.required);
          }
          formGroup.addControl(manyToOneControlName, formControl);
          break;
        case AttributeType.OneToOne:
          abstractControl = this.formControlForOneToOne(nextAttribute, mode, metaPageMap, metaEntityMap, entity);

          // experiment attempting to use setValue() instead of patchValue() need to populate all attributes from data entity
          const controlName = (nextAttribute.name + '_id').toLowerCase();
          formGroup.addControl(controlName, new UntypedFormControl(''));
          break;
        case AttributeType.Date:
          abstractControl = this.formControlForDate(mode);
          break;
        case AttributeType.Boolean:
          abstractControl = this.formControlForBoolean();
          break;
        case AttributeType.Geometry:
          abstractControl = new FormControlWithAttribute({value: null, disabled: mode === "view"});
          break;
        default:
          // WARNING: This has been a bit of a cockroach problem. One of these two lines is "correct" but depending on
          // the low level sequence of processing elsewhere the "right" answer is either '' or null. If you change this
          // line you'll probably get subtle bugs elsewhere. Ideally I'd like it to be null but Angular and JS seem to
          // prefer ''. Don't even get me started on undefined.
          //abstractControl = new FormControlWithAttribute({value: null, disabled: mode === 'view'});
          abstractControl = new FormControlWithAttribute({value: '', disabled: mode === 'view'});
      }

      if(abstractControl) {
        // add validator if required, but ManyToOne is handled different in the formControlForManyToOne() method below
        // suppressValidators was added because when there is a ManyToOne we don't want validators added to the form for
        // the attributes that the user can't edit on the ManyToOne
//        if(nextAttribute.visibility === VisibilityType.Required && !suppressValidators && nextAttribute.type !== AttributeType.ManyToOne) {

        if(nextAttribute.visibility === VisibilityType.Required) {
          this.addValidators(abstractControl, Validators.required);
        }

        (abstractControl as any).attribute = nextAttribute;
        //controls[nextAttribute.name] = abstractControl;
        formGroup.addControl(nextAttribute.name, abstractControl);
      }
      else {
        //console.warn(`No abstractControl created for:`, nextAttribute);
      }
    }

    // Attach cross-field PolygonCenterpoint validators once all sibling controls exist
    if (mode !== 'view') {
      for (const nextAttribute of metaEntity.attributes) {
        const polygonRule = nextAttribute.rules?.find((r) => r.type === RuleType.PolygonCenterpoint);
        if (polygonRule) {
          const centerControl = formGroup.get(nextAttribute.name);
          if (centerControl) {
            const geomAttrName = polygonRule.config?.trim() || 'geometry';
            centerControl.addValidators(polygonCenterpointValidator(nextAttribute.name, geomAttrName));
            centerControl.updateValueAndValidity({ emitEvent: false });

            const geomControl = formGroup.get(geomAttrName);
            if (geomControl) {
              geomControl.valueChanges.subscribe(() => {
                centerControl.updateValueAndValidity();
              });
            }
          }
        }
      }
    }

    // Experimental: For each form add two extra for createdAt and updatedAt fields so that setValue() doesn't barf with
    // NG01001: Cannot find form control with name: 'createdAt'
    formGroup.addControl('createdAt', this.formControlForDate(mode));
    formGroup.addControl('updatedAt', this.formControlForDate(mode));

    return formGroup;
  }

  private formControlForOneToMany(attribute: MetaAttribute,
                                  mode: string,
                                  metaEntityName: string,
                                  metaPageMap: Map<string, MetaPage>,
                                  metaEntityMap: Map<string, MetaEntity>,
                                  entity: any) {
    const formControl = new FormArrayWithAttribute([]);
    const itemArray: [] | null = entity ? (entity as any)[attribute.name] as [] : null;
    if (itemArray) {
      let itemCount = itemArray.length;
      if(itemCount > 0) {
        if (itemCount > 1 && (itemArray as any[]).some((x: any) => x && (x.sort_index != null || x.order_index != null))) {
          (itemArray as any[]).sort((a: any, b: any) => ((a?.sort_index ?? a?.order_index) ?? 0) - ((b?.sort_index ?? b?.order_index) ?? 0));
        }
        const childEntityName = attribute.relationshipTarget;
        for (let i = 0; i < itemCount; i++) {
          const childEntity = itemArray[i];
          const fg = this.createFormGroup(mode, childEntityName, metaPageMap, metaEntityMap, childEntity);

          if (attribute.type === AttributeType.OneToMany) {
            // experiment attempting to use setValue() instead of patchValue() need to populate all attributes from data entity
            const controlName = metaEntityName + 'Id';
            fg.addControl(controlName, new UntypedFormControl(''));
          }
          formControl.push(fg);
        }
      }
    }
    return formControl;
  }

  private formControlForOneToPoly(attribute: MetaAttribute,
                                  mode: string,
                                  metaPageMap: Map<string, MetaPage>,
                                  metaEntityMap: Map<string, MetaEntity>,
                                  entity: any): AbstractControl | null {
    const formControl = new FormArrayWithAttribute([]);

    // TODO: more here iterating through the children and creating their Form Controls
    const itemArray = entity ? (entity as any)[attribute.name] as [] : null;
    let itemCount = itemArray ? itemArray.length : 0;
    if (itemArray && itemCount > 0) {
      for (let i = 0; i < itemCount; i++) {
        const childEntity = itemArray[i];
        const discriminator = attribute.discriminator;
        const childDiscriminatorValue = childEntity[discriminator.discriminatorName];

        if(childDiscriminatorValue) {
          const discriminatorValue = childDiscriminatorValue['name'];
          const childEntityMapping = discriminator.entityMappingList.find(a => a.discriminatorValue === discriminatorValue);
          if (childEntityMapping) {
            const childPageName = childEntityMapping.metaEntityName + ".view_edit"
            const childPage = metaPageMap.get(childPageName);
            if (childPage) {
              const childTemplate = childPage.templates[0];
              console.log(`Adding formGroup for; ${attribute.name}, ${childDiscriminatorValue}, ${childPageName}`);
              formControl.push(this.createFormGroup(mode, childTemplate.metaEntityName, metaPageMap, metaEntityMap, childEntity))
            }
          }
        }
      }
    }

    return formControl;
  }

  private formControlForOneToOne(attribute: MetaAttribute,
                                 mode: string,
                                 metaPageMap: Map<string, MetaPage>,
                                 metaEntityMap: Map<string, MetaEntity>,
                                 entity: any): UntypedFormGroup {

    const childEntityName = attribute.relationshipTarget;
    const childEntity = entity ? (entity as any)[attribute.name] : null;
    return this.createFormGroup(mode, childEntityName, metaPageMap, metaEntityMap, childEntity);
  }

  private formControlForDate(mode: string): UntypedFormControl {
    // See WARNING below: Date does need to be null, otherwise empty string is treated as an invalid Date and prevents
    // "no value" optional dates from allowing the form validation to be valid
    return new FormControlWithAttribute({value: null, disabled: mode === 'view'});
  }

  private formControlForBoolean(): UntypedFormControl {
    // It's important to set this to false as the default value because otherwise the database will reject the default value of ''
    return new FormControlWithAttribute(false);
  }

  private addValidators(control: AbstractControl, validators: ValidatorFn | ValidatorFn[]) {
    // May-2025: During Kea project it was discovered that data validation errors did not appear on the UI for basic
    // data validation like mandatory fields. It turns out that the client-side validation has a problem where validation
    // is performed and will mark the form as invalid, but this does not appear on the UI. The simple workaround at the
    // moment was to disable adding clientside validators and defer all validation to the server, which does result in
    // validation messages being displayed correctly. This method was added to capture the situation, and provide a
    // single place where all validators are added to controls.
    //control.addValidators(validators);
  }
}


export function manyToOneRequiredValidator(configDataIfNeeded: any): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const currentValue = control.value;
    const validationResult = !currentValue || !currentValue.id ? {'required': {value: 'some data'}} : null;
    return validationResult;
  };
}

export function polygonCenterpointValidator(attributeName: string, geometryAttrName = 'geometry'): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    const parent = control.parent;
    if (!parent) {
      return null;
    }
    const geometryControl = parent.get(geometryAttrName);
    if (!geometryControl) {
      return null;
    }
    if (isGeometryPolygon(geometryControl.value) && !isValidGeoJsonPoint(control.value)) {
      return {
        name: attributeName,
        resultType: ResultType.Error,
        message: 'A center point is required when geometry is a Polygon.',
      };
    }
    return null;
  };
}

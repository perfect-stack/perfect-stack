import { Component, Inject, InjectionToken, Input, OnInit, Optional, Type } from '@angular/core';
import { UntypedFormGroup } from '@angular/forms';
import { CellAttribute } from '../../../../meta/page/meta-page-service/meta-page.service';
import { FormContext } from '../../../data-edit/form-service/form.service';

export const CUSTOM_CELL_COMPONENTS = new InjectionToken<Record<string, Type<any>>[]>('CUSTOM_CELL_COMPONENTS');

@Component({
  selector: 'lib-cell',
  templateUrl: './cell.component.html',
  styleUrls: ['./cell.component.css'],
  standalone: false
})
export class CellComponent implements OnInit {

  @Input()
  mode: string | null;

  @Input()
  cell: CellAttribute;

  @Input()
  formGroup: UntypedFormGroup;

  @Input()
  ctx: FormContext;

  @Input()
  idSuffix?: string | null;

  private readonly customComponentMap: Record<string, Type<any>> = {};

  constructor(
    @Optional() @Inject(CUSTOM_CELL_COMPONENTS) customComponentMaps?: Record<string, Type<any>>[] | Record<string, Type<any>>
  ) {
    if (Array.isArray(customComponentMaps)) {
      for (const map of customComponentMaps) {
        if (map) {
          Object.assign(this.customComponentMap, map);
        }
      }
    } else if (customComponentMaps) {
      Object.assign(this.customComponentMap, customComponentMaps);
    }
  }

  ngOnInit(): void {
  }

  getCustomComponent(componentName?: string | null): Type<any> | null {
    if (!componentName) {
      return null;
    }
    return this.customComponentMap[componentName] || null;
  }
}

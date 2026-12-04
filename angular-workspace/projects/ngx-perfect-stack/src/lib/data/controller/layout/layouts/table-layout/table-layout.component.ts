import { ChangeDetectorRef, Component, Input, OnChanges, OnDestroy, OnInit, Optional, SimpleChanges } from '@angular/core';
import { Observable, of, Subscription, switchMap } from 'rxjs';
import { UntypedFormArray, UntypedFormGroup } from '@angular/forms';
import { Router } from '@angular/router';
import { MetaPage, Template } from '../../../../../domain/meta.page';
import { MetaEntity } from '../../../../../domain/meta.entity';
import { CellAttribute } from '../../../../../meta/page/meta-page-service/meta-page.service';
import { MetaEntityService } from '../../../../../meta/entity/meta-entity-service/meta-entity.service';
import { FormContext, FormService } from '../../../../data-edit/form-service/form.service';
import { FormGroupService } from '../../../../data-edit/form-service/form-group.service';
import { DebugService } from '../../../../../utils/debug/debug.service';
import { EventService } from '../../../../../event/event.service';

export interface TableSelectedRowSummary {
  key: string;
  label: string;
}

@Component({
  selector: 'lib-table-layout',
  templateUrl: './table-layout.component.html',
  styleUrls: ['./table-layout.component.css'],
  standalone: false
})
export class TableLayoutComponent implements OnInit, OnChanges, OnDestroy {

  @Input()
  mode: string | null;

  @Input()
  ctx: FormContext;

  @Input()
  template: Template;

  @Input()
  formGroup: UntypedFormGroup;

  @Input()
  relationshipProperty: string;

  @Input()
  idSuffix?: string | null;

  cells$: Observable<CellAttribute[][]>;

  metaEntityMap: Map<string, MetaEntity>;
  metaPageMap: Map<string, MetaPage>;

  selectedRowKeys = new Set<string>();

  private formArraySub: Subscription | null = null;
  private formGroupSub: Subscription | null = null;
  private prunePending = false;
  private destroyed = false;

  constructor(protected readonly metaEntityService: MetaEntityService,
              protected readonly debugService: DebugService,
              protected readonly router: Router,
              protected readonly formService: FormService,
              protected readonly formGroupService: FormGroupService,
              protected readonly cdr: ChangeDetectorRef,
              @Optional() protected readonly eventService?: EventService) { }

  ngOnInit(): void {
    this.updateTable();
    this.updateCells$();
    this.subscribeToFormChanges();
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['ctx'] || changes['template']) {
      this.selectedRowKeys.clear();
    }
    this.updateTable();
    if (changes['template'] || !this.cells$) {
      this.updateCells$();
    }
    this.subscribeToFormChanges();
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.formArraySub?.unsubscribe();
    this.formGroupSub?.unsubscribe();
  }

  private subscribeToFormChanges(): void {
    this.formArraySub?.unsubscribe();
    this.formGroupSub?.unsubscribe();

    if (this.attributes) {
      this.formArraySub = this.attributes.valueChanges.subscribe(() => {
        this.sortAttributesIfConfigured();
        this.schedulePruneMissingSelections();
        this.cdr.markForCheck();
        this.cdr.detectChanges();
      });
    }

    if (this.formGroup) {
      this.formGroupSub = this.formGroup.valueChanges.subscribe(() => {
        this.sortAttributesIfConfigured();
        this.schedulePruneMissingSelections();
        this.cdr.markForCheck();
        this.cdr.detectChanges();
      });
    }
  }

  get effectiveMode(): string | null {
    if (this.template?.displayOnly) {
      return 'view';
    }
    return this.mode ? this.mode : (this.ctx?.mode ?? null);
  }

  get isSelectionEnabled(): boolean {
    return this.template?.selectionMode === 'multiple';
  }

  get hasSelection(): boolean {
    return this.selectedRowKeys.size > 0;
  }

  get selectedRowCount(): number {
    return this.selectedRowKeys.size;
  }

  get allRowsSelected(): boolean {
    if (!this.attributes || this.attributes.length === 0) {
      return false;
    }
    for (let i = 0; i < this.attributes.length; i++) {
      if (!this.selectedRowKeys.has(this.getRowKey(i))) {
        return false;
      }
    }
    return true;
  }

  get someRowsSelected(): boolean {
    return this.hasSelection && !this.allRowsSelected;
  }

  get filterEmptyMessage(): string {
    return this.template?.filterEmptyText || 'No filter applied — select rows below to filter';
  }

  get selectedRowSummaries(): TableSelectedRowSummary[] {
    if (!this.attributes || this.selectedRowKeys.size === 0) {
      return [];
    }
    const summaries: TableSelectedRowSummary[] = [];
    for (let i = 0; i < this.attributes.length; i++) {
      const key = this.getRowKey(i);
      if (this.selectedRowKeys.has(key)) {
        const rowGroup = this.getFormGroupForRow(i);
        summaries.push({
          key,
          label: this.getRowFilterLabel(rowGroup, key),
        });
      }
    }
    return summaries;
  }

  private getRowFilterLabel(rowGroup: UntypedFormGroup | null, fallbackKey: string): string {
    if (!rowGroup) {
      return fallbackKey;
    }
    const explicitAttr = this.template?.filterLabelAttribute;
    if (explicitAttr) {
      const explicitVal = rowGroup.get(explicitAttr)?.value;
      if (explicitVal !== null && explicitVal !== undefined && String(explicitVal).trim().length > 0) {
        return String(explicitVal).trim();
      }
    }
    const firstAttr = this.template?.cells?.[0]?.find((c) => c?.attributeName)?.attributeName;
    if (firstAttr) {
      const firstVal = rowGroup.get(firstAttr)?.value;
      if (firstVal !== null && firstVal !== undefined && String(firstVal).trim().length > 0) {
        return String(firstVal).trim();
      }
    }
    return fallbackKey;
  }

  private getRowKey(rowIdx: number): string {
    const rowGroup = this.getFormGroupForRow(rowIdx);
    const idVal = rowGroup?.get('id')?.value;
    if (idVal !== null && idVal !== undefined && String(idVal).trim().length > 0) {
      return String(idVal);
    }
    if (rowGroup) {
      try {
        return JSON.stringify(rowGroup.getRawValue());
      } catch {
        // fallback to index below
      }
    }
    return String(rowIdx);
  }

  private schedulePruneMissingSelections(): void {
    if (this.prunePending || this.selectedRowKeys.size === 0) {
      return;
    }
    this.prunePending = true;
    Promise.resolve().then(() => {
      this.prunePending = false;
      if (!this.destroyed) {
        this.pruneMissingSelections();
      }
    });
  }

  private pruneMissingSelections(): void {
    if (this.selectedRowKeys.size === 0 || !this.attributes) {
      return;
    }
    const validKeys = new Set<string>();
    for (let i = 0; i < this.attributes.length; i++) {
      validKeys.add(this.getRowKey(i));
    }
    let changed = false;
    for (const key of Array.from(this.selectedRowKeys)) {
      if (!validKeys.has(key)) {
        this.selectedRowKeys.delete(key);
        changed = true;
      }
    }
    if (changed) {
      this.dispatchSelectionChanged();
      this.cdr.markForCheck();
      this.cdr.detectChanges();
    }
  }

  isRowSelected(rowIdx: number): boolean {
    if (!this.isSelectionEnabled) {
      return false;
    }
    return this.selectedRowKeys.has(this.getRowKey(rowIdx));
  }

  toggleRowSelection(rowIdx: number): void {
    if (!this.isSelectionEnabled) {
      return;
    }
    const key = this.getRowKey(rowIdx);
    if (this.selectedRowKeys.has(key)) {
      this.selectedRowKeys.delete(key);
    } else {
      this.selectedRowKeys.add(key);
    }
    this.dispatchSelectionChanged();
    this.cdr.markForCheck();
    this.cdr.detectChanges();
  }

  toggleSelectAll(): void {
    if (!this.isSelectionEnabled || !this.attributes || this.attributes.length === 0) {
      return;
    }
    if (this.allRowsSelected) {
      this.selectedRowKeys.clear();
    } else {
      for (let i = 0; i < this.attributes.length; i++) {
        this.selectedRowKeys.add(this.getRowKey(i));
      }
    }
    this.dispatchSelectionChanged();
    this.cdr.markForCheck();
    this.cdr.detectChanges();
  }

  deselectRowKey(key: string, event?: Event): void {
    event?.stopPropagation();
    if (!this.isSelectionEnabled || !this.selectedRowKeys.has(key)) {
      return;
    }
    this.selectedRowKeys.delete(key);
    this.dispatchSelectionChanged();
    this.cdr.markForCheck();
    this.cdr.detectChanges();
  }

  resetSelection(): void {
    if (!this.isSelectionEnabled || this.selectedRowKeys.size === 0) {
      return;
    }
    this.selectedRowKeys.clear();
    this.dispatchSelectionChanged();
    this.cdr.markForCheck();
    this.cdr.detectChanges();
  }

  private getSelectedRowValues(): any[] {
    if (!this.attributes || this.selectedRowKeys.size === 0) {
      return [];
    }
    const rows: any[] = [];
    for (let i = 0; i < this.attributes.length; i++) {
      const key = this.getRowKey(i);
      if (this.selectedRowKeys.has(key)) {
        const rowGroup = this.getFormGroupForRow(i);
        if (rowGroup) {
          rows.push(rowGroup.getRawValue());
        }
      }
    }
    return rows;
  }

  private dispatchSelectionChanged(): void {
    if (!this.eventService || !this.ctx?.metaPage?.name || !this.template?.channel) {
      return;
    }
    this.eventService.dispatchOnAction(
      this.ctx.metaPage.name,
      this.template.channel,
      this.ctx,
      'filterChange',
      {
        selectedRows: this.getSelectedRowValues(),
        selectedKeys: Array.from(this.selectedRowKeys),
      },
    );
  }

  private updateTable(): void {
    if (!this.relationshipProperty && this.template?.binding) {
      this.relationshipProperty = this.template.binding;
    }

    if (!this.formGroup && this.ctx?.formMap && this.template?.binding) {
      console.log(`TableLayoutComponent: template.binding = ${this.template.binding} formMap contains:`, this.ctx.formMap);
      this.formGroup = this.ctx.formMap.get(this.template.binding) as UntypedFormGroup;
      this.relationshipProperty = this.template.binding;
    }

    this.sortAttributesIfConfigured();
  }

  private sortAttributesIfConfigured(): void {
    if (this.template?.orderByName && this.attributes && this.attributes.length > 1) {
      const orderByName = this.template.orderByName;
      const isDesc = (this.template.orderByDir || 'ASC').toUpperCase() === 'DESC';
      this.attributes.controls.sort((a, b) => {
        const valA = a.get(orderByName)?.value;
        const valB = b.get(orderByName)?.value;
        if (valA == null && valB == null) return 0;
        if (valA == null) return isDesc ? -1 : 1;
        if (valB == null) return isDesc ? 1 : -1;
        if (typeof valA === 'number' && typeof valB === 'number') {
          return isDesc ? valB - valA : valA - valB;
        }
        const strA = String(valA);
        const strB = String(valB);
        return isDesc ? strB.localeCompare(strA) : strA.localeCompare(strB);
      });
    }
  }

  private updateCells$(): void {
    if (this.template?.metaEntityName) {
      this.cells$ = this.metaEntityService.metaEntityMap$.pipe(switchMap((metaEntityMap) => {
        this.metaEntityMap = metaEntityMap;
        const metaEntity = this.metaEntityMap.get(this.template.metaEntityName);
        if(metaEntity) {
          const cells: CellAttribute[][] = this.formService.toCellAttributeArray(this.template, metaEntity);
          return of(cells);
        }
        else {
          throw new Error(`Unable to find metaEntity for; ${this.template.metaEntityName}`);
        }
      }));
    }
  }

  trackByRow(index: number, group: any): any {
    return group?.controls?.['id']?.value ?? index;
  }

  get attributes(): UntypedFormArray | null {
    return this.formGroup && this.relationshipProperty ? this.formGroup.get(this.relationshipProperty) as UntypedFormArray : null;
  }

  getFormGroupForRow(rowIdx: number): UntypedFormGroup | null {
    return this.attributes ? this.attributes.at(rowIdx) as UntypedFormGroup : null;
  }

  getRowIdSuffix(rowIdx: number): string {
    const prefix = this.idSuffix ? `${this.idSuffix}_` : '';
    const binding = this.template?.binding || this.relationshipProperty || 'item';
    return `${prefix}${binding}_${rowIdx}`;
  }

  onAddRow() {
    if(this.effectiveMode === 'edit') {
      const formGroup = this.formGroupService.createFormGroup(this.effectiveMode, this.template.metaEntityName, this.metaPageMap, this.metaEntityMap, null);
      if(this.attributes) {
        console.log('onAddRow()');
        this.attributes.push(formGroup);
        this.cdr.markForCheck();
        this.cdr.detectChanges();
      }
      else {
        console.warn('Unable to find the attributes for this relationship. Is the binding name correct? For example media_files instead of mediaFiles');
      }
    }
  }

  onRowClicked(rowIdx: number) {
    console.log(`row clicked: ${rowIdx}`);
    if(this.template.navigation === 'Enabled') {
      const route = this.template.route;
      if(route) {
        const rowData = this.getFormGroupForRow(rowIdx);

        if(rowData) {
          console.log('got rowData: ', rowData);
          const idControl = rowData.controls['id'];
          console.log('got idControl: ', idControl);
          const id = idControl.value;
          console.log('got id value: ', id);
          if(id) {
            let url = route.replace('${id}', id);
            if(url.includes('?')) {
              url += `&fromId=${this.ctx.id}`;
            }
            console.log(`Navigating to route: ${url}`);
            this.router.navigateByUrl(url);
          }
          else {
            console.warn(`Unable to find id for row ${rowIdx} in rowData ${JSON.stringify(this.formGroup.value)}`);
          }
        }
        else {
          console.warn(`Unable to find row data for row ${rowIdx}`);
        }
      }
      else {
        console.warn(`Template navigation is enabled but no route has been supplied`, this.template);
      }
    } else if (this.isSelectionEnabled) {
      this.toggleRowSelection(rowIdx);
    }
  }

  onDeleteRow(i: number) {
    console.log(`delete row: ${i}`);
    if(this.effectiveMode === 'edit' && this.attributes) {
      this.attributes.removeAt(i);
      this.cdr.markForCheck();
      this.cdr.detectChanges();
    }
  }

  getStyleClasses() {
    let styleClasses = '';
    if(this.template.navigation === 'Enabled') {
      styleClasses += ' table-hover row-navigation';
    } else if (this.isSelectionEnabled) {
      styleClasses += ' table-hover';
    }
    return styleClasses;
  }

  getNoItemsHtml() {
    return this.template.noItemsHtml ? this.template.noItemsHtml : 'No items';
  }

  hasResultsSummary() {
    return !!(this.formGroup?.get('resultsSummary') && this.formGroup.get('resultsSummary')?.value?.length > 0);
  }

  getCellWidth(nextCell: CellAttribute) {
    return nextCell.width === '0' ? '0%' : 'auto';
  }
}


import { ChangeDetectorRef, Component, ElementRef, Input, OnDestroy, OnInit, Optional } from '@angular/core';
import { UntypedFormGroup } from '@angular/forms';
import { Subject, takeUntil } from 'rxjs';
import { FormContext } from '../form-service/form.service';
import { Template, TemplateType, ToolType } from '../../../domain/meta.page';
import {
  MapEditCoordinatorService,
  MapSizeMode,
} from '../../controller/layout/tool-view/map-tool/map-edit-coordinator.service';

@Component({
  selector: 'lib-stockholm-layout-style',
  templateUrl: './stockholm-layout-style.component.html',
  styleUrls: ['./stockholm-layout-style.component.css'],
  standalone: false,
})
export class StockholmLayoutStyleComponent implements OnInit, OnDestroy {
  @Input()
  ctx: FormContext;

  eventHighlighted = false;
  private readonly destroy$ = new Subject<void>();

  constructor(
    private readonly elementRef: ElementRef<HTMLElement>,
    private readonly cdr: ChangeDetectorRef,
    @Optional() public readonly mapCoordinator?: MapEditCoordinatorService,
  ) {}

  ngOnInit(): void {
    if (this.mapCoordinator) {
      this.mapCoordinator.focusEvent$.pipe(takeUntil(this.destroy$)).subscribe(() => {
        const eventSection = this.elementRef.nativeElement.querySelector(
          '[data-map-event-section="true"]',
        ) as HTMLElement | null;
        if (eventSection) {
          this.mapCoordinator!.scrollElementIntoViewBelowMap(eventSection);
          this.eventHighlighted = true;
          this.cdr.markForCheck();
          setTimeout(() => {
            this.eventHighlighted = false;
            this.cdr.markForCheck();
          }, 1800);
        }
      });
    }
  }

  ngOnDestroy(): void {
    this.destroy$.next();
    this.destroy$.complete();
  }

  get headerTemplates() {
    return this.ctx.metaPage.templates.filter((s) => s.type === TemplateType.header);
  }

  get contentTemplates() {
    return this.ctx.metaPage.templates.filter((s) => s.type !== TemplateType.header);
  }

  get currentMapSizeMode(): MapSizeMode {
    return this.mapCoordinator?.mapSizeMode() || 'small';
  }

  get hasMapTemplate(): boolean {
    return this.contentTemplates.some((t) => this.isMapTemplate(t));
  }

  get isSplitViewActive(): boolean {
    return (
      this.currentMapSizeMode === 'split' &&
      this.hasMapTemplate &&
      (typeof window === 'undefined' || window.innerWidth >= 1200)
    );
  }

  get splitGridRowSpan(): number {
    return Math.max(
      1,
      this.contentTemplates.filter((t) => !this.isMapTemplate(t) && !this.shouldHideTemplate(t)).length + 1,
    );
  }

  shouldHideTemplate(template: Template): boolean {
    if (!template || this.ctx?.mode !== 'view') {
      return false;
    }
    const flatCells = (template.cells ?? [])
      .flat()
      .filter((c) => c && (c.attributeName || c.attribute?.name || c.component || c.tool || c.template));
    if (flatCells.length === 0) {
      return false;
    }
    if (!flatCells.every((c) => c.hideWhenEmpty === true && !c.dataProvider && (c.attributeName || c.attribute?.name))) {
      return false;
    }
    const formGroup = this.resolveTemplateFormGroup(template);
    if (!formGroup) {
      return false;
    }
    return flatCells.every((cell) => {
      const attrName = cell.attributeName || cell.attribute?.name;
      if (!attrName) {
        return false;
      }
      const ctrl = formGroup.get(attrName);
      if (!ctrl) {
        return true;
      }
      const ctrlAny = ctrl as any;
      if (typeof ctrlAny.length === 'number') {
        return ctrlAny.length === 0;
      }
      return !ctrl.value || (Array.isArray(ctrl.value) && ctrl.value.length === 0);
    });
  }

  private resolveTemplateFormGroup(template: Template): UntypedFormGroup | null {
    const binding = template.binding;
    if (!binding || !this.ctx?.formMap) {
      return null;
    }
    if (binding.includes('.')) {
      const dotIdx = binding.indexOf('.');
      const rootKey = binding.substring(0, dotIdx);
      const childKey = binding.substring(dotIdx + 1);
      const rootForm = this.ctx.formMap.get(rootKey) as UntypedFormGroup | undefined;
      return (rootForm?.controls?.[childKey] as UntypedFormGroup) ?? null;
    }
    return (this.ctx.formMap.get(binding) as UntypedFormGroup) ?? null;
  }

  isMapTemplate(template: Template): boolean {
    return (
      template?.cells?.some((row) => row?.some((cell) => cell?.tool?.type === ToolType.Map)) ??
      false
    );
  }

  isEventLocationTemplate(template: Template): boolean {
    if (!template || this.isMapTemplate(template) || template.type !== TemplateType.form) {
      return false;
    }
    if (template.metaEntityName === 'Location') {
      return true;
    }
    return (
      template.cells?.some((row) =>
        row?.some(
          (cell) =>
            cell?.attributeName === 'geometry' || cell?.attribute?.name === 'geometry',
        ),
      ) ?? false
    );
  }

  isStickyMapTemplate(template: Template): boolean {
    return (
      this.isMapTemplate(template) &&
      (this.currentMapSizeMode === 'small' || this.currentMapSizeMode === 'medium')
    );
  }
}

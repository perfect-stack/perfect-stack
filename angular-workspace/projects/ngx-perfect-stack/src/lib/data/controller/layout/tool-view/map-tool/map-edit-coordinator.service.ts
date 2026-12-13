import { Injectable, Optional, signal } from '@angular/core';
import { UntypedFormArray, UntypedFormGroup } from '@angular/forms';
import { Subject } from 'rxjs';
import { MapPreferencesService } from './map-preferences.service';

export type MapTargetKind = 'event' | 'occurrence';
export type MapEditPhase =
  | 'idle'
  | 'updating'
  | 'drawing'
  | 'awaiting-centerpoint'
  | 'quick-move';
export type MapDrawTool = 'point' | 'polyline' | 'polygon';
export type MapSizeMode = 'small' | 'medium' | 'split' | 'fullscreen';

export interface MapEditTarget {
  kind: MapTargetKind;
  index?: number;
  label: string;
  formGroup: UntypedFormGroup;
  geometryAttr: string;
  centerpointAttr: string;
}

export interface MapEditRequest {
  target: MapEditTarget;
  mode: 'geometry' | 'centerpoint';
  drawTool?: MapDrawTool;
}

export interface MapPanRequest {
  target: MapEditTarget;
  force?: boolean;
}

/**
 * Resolves a MapEditTarget from a child FormGroup (either Location or an Occurrence row inside a FormArray).
 */
export function resolveTargetFromFormGroup(
  formGroup: UntypedFormGroup | null | undefined,
  geometryAttr = 'geometry',
  centerpointAttr = 'centerpoint',
): MapEditTarget | null {
  if (!formGroup) {
    return null;
  }

  const isFormArray = (ctrl: any): ctrl is UntypedFormArray =>
    !!ctrl &&
    (ctrl instanceof UntypedFormArray ||
      (Array.isArray(ctrl.controls) && typeof ctrl.at === 'function'));

  const parent = formGroup.parent;
  if (isFormArray(parent)) {
    const index = parent.controls.indexOf(formGroup);
    const resolvedIndex = index >= 0 ? index : 0;
    return {
      kind: 'occurrence',
      index: resolvedIndex,
      label: `Occurrence #${resolvedIndex + 1}`,
      formGroup,
      geometryAttr,
      centerpointAttr,
    };
  }

  // Support OneToOne child FormGroup (e.g. Occurrence.location) nested inside a FormArray row
  const grandParent = parent?.parent;
  if (parent && isFormArray(grandParent)) {
    const index = grandParent.controls.indexOf(parent);
    const resolvedIndex = index >= 0 ? index : 0;
    return {
      kind: 'occurrence',
      index: resolvedIndex,
      label: `Occurrence #${resolvedIndex + 1}`,
      formGroup,
      geometryAttr,
      centerpointAttr,
    };
  }

  return {
    kind: 'event',
    label: parent ? 'Event Location' : 'Location',
    formGroup,
    geometryAttr,
    centerpointAttr,
  };
}

@Injectable({
  providedIn: 'root',
})
export class MapEditCoordinatorService {
  readonly hasRegisteredMap = signal<boolean>(false);
  readonly activeTarget = signal<MapEditTarget | null>(null);
  readonly editPhase = signal<MapEditPhase>('idle');
  readonly activeDrawTool = signal<MapDrawTool | null>(null);
  readonly hoveredTarget = signal<{ kind: MapTargetKind; index?: number } | null>(null);
  readonly mapSizeMode = signal<MapSizeMode>('small');

  readonly editRequest$ = new Subject<MapEditRequest>();
  readonly focusCard$ = new Subject<number>();
  readonly focusEvent$ = new Subject<void>();
  readonly panToTarget$ = new Subject<MapPanRequest>();
  readonly cancelEdit$ = new Subject<void>();

  constructor(@Optional() private readonly mapPreferences?: MapPreferencesService) {
    this.mapSizeMode.set(this.mapPreferences?.getSizeMode() ?? 'small');
  }

  registerMap(): void {
    this.hasRegisteredMap.set(true);
  }

  unregisterMap(): void {
    this.hasRegisteredMap.set(false);
    this.activeTarget.set(null);
    this.editPhase.set('idle');
    this.activeDrawTool.set(null);
    this.hoveredTarget.set(null);
    this.mapSizeMode.set(this.mapPreferences?.getSizeMode() ?? 'small');
  }

  isTargetActive(
    formGroup: UntypedFormGroup | null | undefined,
    geometryAttr?: string,
  ): boolean {
    const active = this.activeTarget();
    if (!active || !formGroup) {
      return false;
    }
    if (active.formGroup !== formGroup) {
      return false;
    }
    if (geometryAttr && active.geometryAttr !== geometryAttr) {
      return false;
    }
    return this.editPhase() !== 'idle';
  }

  isAwaitingCenterpointFor(formGroup: UntypedFormGroup | null | undefined): boolean {
    const active = this.activeTarget();
    return (
      !!active &&
      !!formGroup &&
      active.formGroup === formGroup &&
      this.editPhase() === 'awaiting-centerpoint'
    );
  }

  editTarget(target: MapEditTarget): void {
    const geomVal = target.formGroup?.get(target.geometryAttr)?.value;
    const hasGeom = geomVal !== null && geomVal !== undefined && geomVal !== '';
    this.activeTarget.set(target);
    this.editPhase.set(hasGeom ? 'updating' : 'drawing');
    this.activeDrawTool.set(hasGeom ? null : 'point');
    this.editRequest$.next({ target, mode: 'geometry' });
  }

  startDraw(tool: MapDrawTool): void {
    this.editPhase.set('drawing');
    this.activeDrawTool.set(tool);
  }

  startSetCenterpoint(target: MapEditTarget): void {
    this.activeTarget.set(target);
    this.editPhase.set('awaiting-centerpoint');
    this.activeDrawTool.set(null);
    this.editRequest$.next({ target, mode: 'centerpoint' });
  }

  setPhase(phase: MapEditPhase): void {
    this.editPhase.set(phase);
    if (phase !== 'drawing') {
      this.activeDrawTool.set(null);
    }
  }

  setHoveredTarget(hovered: { kind: MapTargetKind; index?: number } | null): void {
    this.hoveredTarget.set(hovered);
  }

  exitEdit(): void {
    this.activeTarget.set(null);
    this.editPhase.set('idle');
    this.activeDrawTool.set(null);
    this.cancelEdit$.next();
  }

  focusCard(index: number): void {
    this.focusCard$.next(index);
  }

  focusEvent(): void {
    this.focusEvent$.next();
  }

  scrollElementIntoViewBelowMap(
    el: HTMLElement | null | undefined,
    gapPx = 12,
  ): void {
    if (!el || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    const mode = this.mapSizeMode();
    const isSplitActive = mode === 'split' && window.innerWidth >= 1200;

    let topOffset = gapPx;

    if (!isSplitActive && (mode === 'small' || mode === 'medium')) {
      const stickyMap = document.querySelector(
        '.sticky-map-template',
      ) as HTMLElement | null;
      if (stickyMap) {
        const stickyTopCss = parseFloat(window.getComputedStyle(stickyMap).top);
        const stickyTop = Number.isFinite(stickyTopCss) ? stickyTopCss : 0;
        const mapHeight = stickyMap.getBoundingClientRect().height;
        if (mapHeight > 0) {
          topOffset = stickyTop + mapHeight + gapPx;
        }
      }
    }

    const elRect = el.getBoundingClientRect();
    const elDocTop = window.scrollY + elRect.top;
    const targetScrollTop = Math.max(0, elDocTop - topOffset);

    window.scrollTo({
      top: targetScrollTop,
      behavior: 'smooth',
    });
  }

  panToTarget(target: MapEditTarget, force = false): void {
    this.panToTarget$.next({ target, force });
  }

  setMapSizeMode(mode: MapSizeMode): void {
    this.mapSizeMode.set(mode);
  }
}

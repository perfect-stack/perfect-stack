import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  DoCheck,
  effect,
  ElementRef,
  HostListener,
  Inject,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Optional,
  ViewChild,
} from '@angular/core';
import { AbstractControl, FormArray, FormGroup, UntypedFormArray, UntypedFormGroup } from '@angular/forms';
import { Router } from '@angular/router';
import { DateTimeFormatter, ZoneId, ZonedDateTime } from '@js-joda/core';
import { Locale } from '@js-joda/locale_en';
import '@js-joda/timezone';
import { catchError, distinctUntilChanged, forkJoin, map, of, Subject, Subscription, takeUntil } from 'rxjs';

import * as reactiveUtils from '@arcgis/core/core/reactiveUtils';
import type { ResourceHandle } from '@arcgis/core/core/Handles';
import Graphic from '@arcgis/core/Graphic';
import EsriMap from '@arcgis/core/Map';
import Multipoint from '@arcgis/core/geometry/Multipoint';
import Point from '@arcgis/core/geometry/Point';
import Polygon from '@arcgis/core/geometry/Polygon';
import Polyline from '@arcgis/core/geometry/Polyline';
import * as labelPointOperator from '@arcgis/core/geometry/operators/labelPointOperator';
import * as webMercatorUtils from '@arcgis/core/geometry/support/webMercatorUtils';
import FeatureLayer from '@arcgis/core/layers/FeatureLayer';
import GraphicsLayer from '@arcgis/core/layers/GraphicsLayer';
import TileLayer from '@arcgis/core/layers/TileLayer';
import PictureMarkerSymbol from '@arcgis/core/symbols/PictureMarkerSymbol';
import SimpleFillSymbol from '@arcgis/core/symbols/SimpleFillSymbol';
import SimpleLineSymbol from '@arcgis/core/symbols/SimpleLineSymbol';
import SimpleMarkerSymbol from '@arcgis/core/symbols/SimpleMarkerSymbol';
import TextSymbol from '@arcgis/core/symbols/TextSymbol';
import Expand from '@arcgis/core/widgets/Expand';
import MapView from '@arcgis/core/views/MapView';
import Sketch from '@arcgis/core/widgets/Sketch';

import { MetaAttribute, MetaEntity } from '../../../../../domain/meta.entity';
import { MapReferenceLayer, MapTool } from '../../../../../domain/meta.page';
import { NgxPerfectStackConfig, STACK_CONFIG } from '../../../../../ngx-perfect-stack-config';
import { PropertySheetService } from '../../../../../template/property-sheet/property-sheet.service';
import { FormContext, FormControlWithAttribute } from '../../../../data-edit/form-service/form.service';
import { TypeaheadService } from '../../controls/many-to-one-control/typeahead.service';
import { MapAttributionService } from './map-attribution.service';
import {
  MapDrawTool,
  MapEditCoordinatorService,
  MapEditRequest,
  MapEditTarget,
  MapPanRequest,
  MapSizeMode,
  resolveTargetFromFormGroup,
} from './map-edit-coordinator.service';
import { MapPreferencesService } from './map-preferences.service';
import { GeoJsonPoint, MapService, parseGeoJsonGeometry } from './map.service';

export const LINZ_MAP_SERVICE_URL =
  'https://services1.arcgisonline.co.nz/arcgis/rest/services/LINZ/geotiffs/MapServer';
export const SATELLITE_MAP_SERVICE_URL =
  'https://services1.arcgisonline.co.nz/arcgis/rest/services/Imagery/newzealand/MapServer';
export const WORLD_TOPO_MAP_SERVICE_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer';
export const WORLD_IMAGERY_MAP_SERVICE_URL =
  'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer';

export const OCCURRENCE_SPIDERFY_LIMIT = 10;
export const CLUSTER_PILL_COLOR = '#4f46e5';
export const CLUSTER_PILL_ACTIVE_COLOR = '#ff2dc0';
export const DRAW_DOUBLE_CLICK_DELAY_MS = 650;
export const DRAW_DOUBLE_TOUCH_DELAY_MS = 700;
export const DRAW_DOUBLE_CLICK_DISTANCE_PX = 14;

export interface ClusterPopoverItem {
  index: number;
  displayIndex: number;
  label: string;
  taxonId: string | null;
  taxonName: string;
  recordNumber: string;
  dateLabel: string;
  statusLabel: string;
}

export interface ClusterSpeciesGroup {
  taxonId: string | null;
  taxonName: string;
  count: number;
  indices: number[];
}

export interface ClusterPopoverState {
  clusterKey: string;
  totalCount: number;
  indices: number[];
  items: ClusterPopoverItem[];
  speciesGroups: ClusterSpeciesGroup[];
  activeTab: 'species' | 'items';
  selectedTaxonFilter: string | null;
  filterText: string;
  visibleLimit: number;
  isLoadingTaxa: boolean;
}

interface OccurrenceAnchor {
  index: number;
  point: Point;
  badgeColor: string;
  labelText: string;
  isHighlighted: boolean;
}

interface PreservedMapCamera {
  lat: number;
  lng: number;
  scale?: number;
}

@Component({
  selector: 'lib-map-tool',
  templateUrl: './map-tool.component.html',
  styleUrls: ['./map-tool.component.css'],
  standalone: false,
})
export class MapToolComponent implements OnInit, AfterViewInit, OnDestroy, DoCheck {
  get mapHeight(): string {
    if (this.mapTool?.height) {
      return this.mapTool.height;
    }
    return this.height || '300px';
  }

  private static readonly EMPTY_ITEMS: any[] = [];
  private lastItemsRef: any[] | null = MapToolComponent.EMPTY_ITEMS;
  private lastOccurrenceCount = -1;

  @Input()
  mapTool: MapTool;

  @Input()
  ctx: FormContext;

  @Input()
  formGroup?: FormGroup;

  @Input()
  editorMode = false;

  @Input()
  height = '300px';

  @Input()
  zoom = 10;

  @Input()
  items?: any[];

  @Input()
  basemap: 'topo' | 'satellite' = 'topo';

  activeBasemap: 'topo' | 'satellite' = 'topo';
  coordSystemMode: 'nztm' | 'global' = 'nztm';

  referenceFeatureLayers: { layer: FeatureLayer; config: MapReferenceLayer }[] = [];
  private referenceLayerVisibility: Record<string, boolean> = {};
  expandWidget?: Expand;

  @ViewChild('mapWrapper', { static: false })
  mapWrapper?: ElementRef<HTMLDivElement>;

  @ViewChild('mapContainer', { static: false })
  mapContainer?: ElementRef<HTMLDivElement>;

  isDesktopSplitEligible = typeof window !== 'undefined' ? window.innerWidth >= 1200 : true;
  isCssFullscreen = false;
  private preFullscreenMode: MapSizeMode = 'small';

  mapView?: MapView;
  graphicsLayer?: GraphicsLayer;
  leaderGraphicsLayer?: GraphicsLayer;
  eventGraphicsLayer?: GraphicsLayer;
  occurrenceGraphicsLayer?: GraphicsLayer;
  activeEditLayer?: GraphicsLayer;
  tileLayer?: TileLayer;
  topoLayer?: TileLayer;
  satelliteLayer?: TileLayer;
  map?: EsriMap;
  sketch?: Sketch;

  hasMarker = false;
  hasEventLayerData = false;
  occurrenceCount = 0;
  hasCollapsedClusters = false;
  highlightedIndex: number | null = null;
  clusterPopover: ClusterPopoverState | null = null;

  private hasInitializedView = false;
  private isInternalMapUpdate = false;
  private isSwitchingSketch = false;
  private isRebuildingMap = false;
  private isViewReadyForViewportSync = false;
  private pendingGoToCount = 0;
  private pendingPanRequest: MapPanRequest | null = null;
  private activeEditKind: 'geometry' | 'centerpoint' = 'geometry';

  private occurrenceAnchors: OccurrenceAnchor[] = [];
  private occurrenceBadgeGraphics: Graphic[] = [];
  private leaderGraphics: Graphic[] = [];
  private eventAnchorPoint: Point | null = null;
  private viewStationaryHandle?: ResourceHandle;
  private readonly typeaheadLabelCache = new Map<string, string>();

  geometryControl?: AbstractControl;
  centerpointControl?: AbstractControl;
  eastingControl?: AbstractControl;
  northingControl?: AbstractControl;
  locationControl?: AbstractControl;
  occurrencesArray?: UntypedFormArray;

  private formSub?: Subscription;
  private occSub?: Subscription;
  private clusterLookupSub?: Subscription;
  private attributionHandle?: ResourceHandle;
  private expandTopLayerHandle?: ResourceHandle;
  private expandExpandedHandle?: ResourceHandle;
  private immediateClickDrawHandle?: ResourceHandle;
  private lastDrawClick: { x: number; y: number; time: number } | null = null;
  private hasConfiguredImmediateDoubleClick = false;
  isLayerMenuOpen = false;
  private globalClickListener?: (event: MouseEvent) => void;
  private destroy$ = new Subject<void>();

  constructor(
    protected readonly mapService: MapService,
    protected readonly propertySheetService: PropertySheetService,
    protected readonly ngZone: NgZone,
    protected readonly cdr: ChangeDetectorRef,
    protected readonly attributionService: MapAttributionService,
    protected readonly router: Router,
    @Optional() @Inject(STACK_CONFIG) protected readonly stackConfig?: NgxPerfectStackConfig,
    @Optional() public readonly mapCoordinator?: MapEditCoordinatorService,
    @Optional() protected readonly mapPreferences?: MapPreferencesService,
    @Optional() protected readonly typeaheadService?: TypeaheadService,
  ) {
    if (this.mapCoordinator) {
      effect(() => {
        // Track active target, edit phase, hovered target, and size mode signals
        this.mapCoordinator!.activeTarget();
        this.mapCoordinator!.editPhase();
        this.mapCoordinator!.hoveredTarget();
        this.mapCoordinator!.mapSizeMode();

        if (!this.editorMode && this.mapView && this.eventGraphicsLayer) {
          queueMicrotask(() => {
            if (this.mapView && !this.isRebuildingMap) {
              this.renderAllFeatures(false);
              this.cdr.markForCheck();
            }
          });
        }
      });
    }
  }

  get isEditMode(): boolean {
    return this.ctx?.mode === 'edit';
  }

  get isSearchMapMode(): boolean {
    return this.getItems().length > 0;
  }

  get isSplitSupported(): boolean {
    return (
      this.isDesktopSplitEligible &&
      !this.isSearchMapMode &&
      this.mapTool?.binding !== 'results' &&
      this.ctx?.metaPage?.type !== 'search'
    );
  }

  get currentSizeMode(): MapSizeMode {
    return this.mapCoordinator?.mapSizeMode() || 'small';
  }

  get isFullscreenActive(): boolean {
    return (
      this.isCssFullscreen ||
      (typeof document !== 'undefined' &&
        !!this.mapWrapper?.nativeElement &&
        document.fullscreenElement === this.mapWrapper.nativeElement)
    );
  }

  get effectiveMapHeight(): string {
    if (
      this.isFullscreenActive ||
      this.currentSizeMode === 'fullscreen' ||
      (this.currentSizeMode === 'split' && this.isSplitSupported)
    ) {
      return '100%';
    }
    if (this.currentSizeMode === 'medium') {
      return 'clamp(380px, 50vh, 600px)';
    }
    if (this.mapTool?.height) {
      return this.mapTool.height;
    }
    if (this.height && this.height !== '300px') {
      return this.height;
    }
    return 'clamp(240px, 32vh, 300px)';
  }

  get currentOccurrenceCycleIndex(): number {
    const active = this.mapCoordinator?.activeTarget();
    if (active?.kind === 'occurrence' && typeof active.index === 'number') {
      return active.index;
    }
    const hovered = this.mapCoordinator?.hoveredTarget();
    if (hovered?.kind === 'occurrence' && typeof hovered.index === 'number') {
      return hovered.index;
    }
    return -1;
  }

  get activeTargetDisplayLabel(): string {
    const active = this.mapCoordinator?.activeTarget();
    if (!active) {
      return '';
    }
    if (active.kind === 'occurrence') {
      const idx = (active.index ?? 0) + 1;
      const val = active.formGroup?.value;
      const taxonName =
        val?.taxon?.canonical_name ||
        val?.taxon?.common_name ||
        val?.taxon?.name ||
        val?.record_number;
      return taxonName ? `Occurrence #${idx} — ${taxonName}` : `Occurrence #${idx}`;
    }
    return active.label || 'Event Location';
  }

  get isActiveTargetPolygon(): boolean {
    const active = this.mapCoordinator?.activeTarget();
    if (!active) {
      return false;
    }
    const geo = parseGeoJsonGeometry(active.formGroup?.get(active.geometryAttr)?.value);
    return geo?.type === 'Polygon' || geo?.type === 'MultiPolygon';
  }

  ngOnInit(): void {
    const savedBasemap = this.mapPreferences?.getBasemap();
    if (savedBasemap) {
      this.activeBasemap = savedBasemap;
    } else if (this.mapTool?.basemap === 'satellite' || this.basemap === 'satellite') {
      this.activeBasemap = 'satellite';
    }

    if (!this.editorMode && this.mapCoordinator) {
      const savedSizeMode = this.mapPreferences?.getSizeMode() ?? 'small';
      const initialSizeMode: MapSizeMode =
        savedSizeMode === 'split' && !this.isSplitSupported ? 'medium' : savedSizeMode;
      this.mapCoordinator.setMapSizeMode(initialSizeMode);
    }

    this.initFormListeners();
    this.initCoordinatorListeners();
  }

  ngAfterViewInit(): void {
    if (this.editorMode) {
      return;
    }
    this.mapCoordinator?.registerMap();
    this.coordSystemMode = this.hasCoordinatesOutsideNztm() ? 'global' : 'nztm';
    this.initMap(true);
  }

  ngDoCheck(): void {
    if (this.editorMode) {
      return;
    }

    if (this.mapCoordinator && this.currentSizeMode === 'split' && !this.isSplitSupported) {
      this.mapCoordinator.setMapSizeMode('medium');
    }

    const currentItems = this.getItems();
    if (currentItems !== this.lastItemsRef) {
      this.lastItemsRef = currentItems;
      if (this.mapView && this.eventGraphicsLayer) {
        this.updateMapLocation(false);
      }
    }

    // Re-bind occurrences FormArray if it appeared or changed row count outside valueChanges
    const resolvedOcc = this.resolveOccurrencesArray();
    if (resolvedOcc !== this.occurrencesArray) {
      this.bindOccurrencesListener(resolvedOcc);
      if (this.mapView && this.eventGraphicsLayer) {
        this.renderAllFeatures(false);
      }
    } else if (resolvedOcc && resolvedOcc.length !== this.lastOccurrenceCount) {
      this.lastOccurrenceCount = resolvedOcc.length;
      if (this.mapView && this.eventGraphicsLayer) {
        this.renderAllFeatures(false);
      }
    }
  }

  ngOnDestroy(): void {
    this.exitFullscreenIfActive();
    if (!this.editorMode) {
      this.mapCoordinator?.unregisterMap();
    }
    this.formSub?.unsubscribe();
    this.occSub?.unsubscribe();
    this.clusterLookupSub?.unsubscribe();
    this.destroy$.next();
    this.destroy$.complete();
    if (this.globalClickListener) {
      window.removeEventListener('click', this.globalClickListener, { capture: true });
      this.globalClickListener = undefined;
    }
    this.cleanupEsriResources();
    this.attributionService.clearAttribution();
  }

  @HostListener('window:resize')
  onWindowResize(): void {
    if (typeof window === 'undefined') {
      return;
    }
    this.isDesktopSplitEligible = window.innerWidth >= 1200;
    if (!this.isDesktopSplitEligible && this.currentSizeMode === 'split') {
      this.mapCoordinator?.setMapSizeMode('medium');
    }
    this.cdr.markForCheck();
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    if (typeof document === 'undefined' || !this.mapCoordinator) {
      return;
    }
    const wrapperEl = this.mapWrapper?.nativeElement;
    const isNativeFs = !!wrapperEl && document.fullscreenElement === wrapperEl;
    if (!isNativeFs && !this.isCssFullscreen && this.currentSizeMode === 'fullscreen') {
      this.mapCoordinator.setMapSizeMode(this.preFullscreenMode);
      setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
        this.cdr.markForCheck();
      }, 60);
    }
  }

  @HostListener('window:keydown', ['$event'])
  onWindowKeyDown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || this.editorMode) {
      return;
    }
    if (this.clusterPopover) {
      this.closeClusterPopover();
      return;
    }
    if (this.isCssFullscreen) {
      this.setMapSizeMode(this.preFullscreenMode);
      return;
    }
    if (this.mapCoordinator && this.mapCoordinator.editPhase() !== 'idle') {
      this.doneEditingTarget();
    }
  }

  setMapSizeMode(mode: MapSizeMode): void {
    if (!this.mapCoordinator) {
      return;
    }

    if (mode === 'fullscreen') {
      if (this.currentSizeMode === 'fullscreen' && this.isFullscreenActive) {
        this.setMapSizeMode(this.preFullscreenMode);
        return;
      }
      if (this.currentSizeMode !== 'fullscreen') {
        this.preFullscreenMode = this.currentSizeMode;
      }
      this.mapCoordinator.setMapSizeMode('fullscreen');
      const wrapperEl = this.mapWrapper?.nativeElement;
      if (wrapperEl && typeof wrapperEl.requestFullscreen === 'function') {
        wrapperEl
          .requestFullscreen()
          .then(() => {
            this.isCssFullscreen = false;
            this.cdr.markForCheck();
          })
          .catch(() => {
            this.isCssFullscreen = true;
            this.cdr.markForCheck();
          });
      } else {
        this.isCssFullscreen = true;
      }
    } else {
      const targetMode: MapSizeMode =
        mode === 'split' && !this.isDesktopSplitEligible ? 'medium' : mode;
      this.exitFullscreenIfActive();
      this.mapCoordinator.setMapSizeMode(targetMode);
      this.mapPreferences?.setSizeMode(targetMode);
    }

    setTimeout(() => {
      window.dispatchEvent(new Event('resize'));
      if (this.occurrenceAnchors.length > 1) {
        this.updateOccurrenceBadges();
      }
      this.cdr.markForCheck();
    }, 60);
  }

  private exitFullscreenIfActive(): void {
    this.isCssFullscreen = false;
    if (
      typeof document !== 'undefined' &&
      this.mapWrapper?.nativeElement &&
      document.fullscreenElement === this.mapWrapper.nativeElement &&
      typeof document.exitFullscreen === 'function'
    ) {
      document.exitFullscreen().catch(() => {});
    }
  }

  selectFullscreenOccurrence(delta: number): void {
    const occArray = this.resolveOccurrencesArray();
    if (!occArray || occArray.length === 0 || !this.mapCoordinator) {
      return;
    }
    const count = occArray.length;
    const curr = this.currentOccurrenceCycleIndex;
    const nextIdx =
      curr >= 0 ? (curr + delta + count) % count : delta >= 0 ? 0 : count - 1;
    const occForm = occArray.at(nextIdx) as UntypedFormGroup;
    const occLocForm = this.resolveOccurrenceLocationForm(occForm) ?? occForm;
    const target = resolveTargetFromFormGroup(occLocForm, 'geometry', 'centerpoint');
    if (!target) {
      return;
    }
    this.panMapToTarget(target);
    if (this.isEditMode) {
      this.mapCoordinator.editTarget(target);
    } else {
      this.mapCoordinator.setHoveredTarget({ kind: 'occurrence', index: nextIdx });
      this.mapCoordinator.focusCard(nextIdx);
    }
    this.cdr.markForCheck();
  }

  selectFullscreenEvent(): void {
    const locForm = this.getLocationForm() as UntypedFormGroup | null;
    if (!locForm || !this.mapCoordinator) {
      return;
    }
    const target = resolveTargetFromFormGroup(
      locForm,
      this.mapTool?.geometry?.trim() || 'geometry',
      this.mapTool?.centerpoint?.trim() || 'centerpoint',
    );
    if (!target) {
      return;
    }
    this.panMapToTarget(target);
    if (this.isEditMode) {
      this.mapCoordinator.editTarget(target);
    } else {
      this.mapCoordinator.setHoveredTarget({ kind: 'event' });
    }
    this.cdr.markForCheck();
  }

  private cleanupEsriResources(): void {
    if (this.attributionHandle) {
      this.attributionHandle.remove();
      this.attributionHandle = undefined;
    }
    if (this.viewStationaryHandle) {
      this.viewStationaryHandle.remove();
      this.viewStationaryHandle = undefined;
    }
    if (this.immediateClickDrawHandle) {
      this.immediateClickDrawHandle.remove();
      this.immediateClickDrawHandle = undefined;
    }
    this.lastDrawClick = null;
    this.hasConfiguredImmediateDoubleClick = false;
    if (this.sketch) {
      this.sketch.destroy();
      this.sketch = undefined;
    }
    if (this.expandTopLayerHandle) {
      this.expandTopLayerHandle.remove();
      this.expandTopLayerHandle = undefined;
    }
    if (this.expandExpandedHandle) {
      this.expandExpandedHandle.remove();
      this.expandExpandedHandle = undefined;
    }
    this.isLayerMenuOpen = false;
    if (this.expandWidget) {
      this.expandWidget.destroy();
      this.expandWidget = undefined;
    }
    if (this.referenceFeatureLayers.length > 0) {
      for (const ref of this.referenceFeatureLayers) {
        ref.layer.destroy();
      }
      this.referenceFeatureLayers = [];
    }
    if (this.topoLayer) {
      this.topoLayer.destroy();
      this.topoLayer = undefined;
    }
    if (this.satelliteLayer) {
      this.satelliteLayer.destroy();
      this.satelliteLayer = undefined;
    }
    if (this.mapView) {
      this.mapView.destroy();
      this.mapView = undefined;
    }
    this.map = undefined;
    this.leaderGraphicsLayer = undefined;
    this.eventGraphicsLayer = undefined;
    this.occurrenceGraphicsLayer = undefined;
    this.activeEditLayer = undefined;
    this.graphicsLayer = undefined;
    this.leaderGraphics = [];
    this.occurrenceBadgeGraphics = [];
    this.occurrenceAnchors = [];
    this.isViewReadyForViewportSync = false;
    this.pendingGoToCount = 0;
    this.pendingPanRequest = null;
  }

  setBasemap(type: 'topo' | 'satellite'): void {
    this.activeBasemap = type;
    this.mapPreferences?.setBasemap(type);
    if (this.topoLayer) {
      this.topoLayer.visible = type === 'topo';
    }
    if (this.satelliteLayer) {
      this.satelliteLayer.visible = type === 'satellite';
    }
    this.cdr.markForCheck();
  }

  getItems(): any[] {
    if (this.items && this.items.length > 0) {
      return this.items;
    }

    const binding = this.mapTool?.binding || 'results';

    if (this.ctx?.dataMap) {
      const dataResult =
        this.ctx.dataMap.get(binding)?.result || this.ctx.dataMap.get('results')?.result;
      if (Array.isArray(dataResult) && dataResult.length > 0) {
        return dataResult;
      }
    }

    if (this.ctx?.formMap) {
      const formGroup = (this.ctx.formMap.get(binding) ||
        this.ctx.formMap.get('results')) as FormGroup;
      if (formGroup) {
        const formArray = formGroup.get(binding) || formGroup.get('results');
        if (formArray && (formArray instanceof FormArray || (formArray as any)?.controls)) {
          return typeof (formArray as any).getRawValue === 'function'
            ? (formArray as any).getRawValue()
            : formArray.value;
        }
        if (typeof (formGroup as any).getRawValue === 'function') {
          const raw = (formGroup as any).getRawValue();
          if (Array.isArray(raw)) return raw;
          if (raw[binding] && Array.isArray(raw[binding])) return raw[binding];
          if (raw.results && Array.isArray(raw.results)) return raw.results;
        }
        if (Array.isArray(formGroup.value)) {
          return formGroup.value;
        }
      }
    }

    return MapToolComponent.EMPTY_ITEMS;
  }

  static resolveProperty(obj: any, path: string | undefined): any {
    if (!obj || !path) {
      return undefined;
    }
    const parts = path.split('.');
    let current = obj;
    for (const part of parts) {
      if (current == null) {
        return undefined;
      }
      current = current[part];
    }
    return current;
  }

  hasGeometryBinding(): boolean {
    return !!(
      this.mapTool?.geometry &&
      typeof this.mapTool.geometry === 'string' &&
      this.mapTool.geometry.trim().length > 0
    );
  }

  hasCenterpointBinding(): boolean {
    return !!(
      this.mapTool?.centerpoint &&
      typeof this.mapTool.centerpoint === 'string' &&
      this.mapTool.centerpoint.trim().length > 0
    );
  }

  hasEastingBinding(): boolean {
    return !!(
      this.mapTool?.easting &&
      typeof this.mapTool.easting === 'string' &&
      this.mapTool.easting.trim().length > 0
    );
  }

  hasNorthingBinding(): boolean {
    return !!(
      this.mapTool?.northing &&
      typeof this.mapTool.northing === 'string' &&
      this.mapTool.northing.trim().length > 0
    );
  }

  getGeometryControl(): AbstractControl | null {
    if (!this.hasGeometryBinding()) {
      return null;
    }
    if (this.geometryControl) {
      return this.geometryControl;
    }
    const geomName = this.mapTool.geometry!.trim();
    const locationForm = this.getLocationForm();
    if (locationForm?.controls[geomName]) {
      this.geometryControl = locationForm.controls[geomName];
      return this.geometryControl;
    }
    if (this.ctx?.formMap) {
      for (const form of this.ctx.formMap.values()) {
        if (form instanceof FormGroup && form.controls[geomName]) {
          this.geometryControl = form.controls[geomName];
          return this.geometryControl;
        }
      }
    }
    return null;
  }

  getCenterpointControl(): AbstractControl | null {
    if (this.centerpointControl) {
      return this.centerpointControl;
    }
    const cpName = this.mapTool?.centerpoint?.trim() || 'centerpoint';
    const locationForm = this.getLocationForm();
    if (locationForm?.controls[cpName]) {
      this.centerpointControl = locationForm.controls[cpName];
      return this.centerpointControl;
    }
    return null;
  }

  getEastingControl(): AbstractControl | null {
    if (!this.hasEastingBinding()) {
      return null;
    }
    if (this.eastingControl) {
      return this.eastingControl;
    }
    const name = this.mapTool.easting!.trim();
    const locationForm = this.getLocationForm();
    if (locationForm?.controls[name]) {
      this.eastingControl = locationForm.controls[name];
      return this.eastingControl;
    }
    if (this.ctx?.formMap) {
      for (const form of this.ctx.formMap.values()) {
        if (form instanceof FormGroup && form.controls[name]) {
          this.eastingControl = form.controls[name];
          return this.eastingControl;
        }
      }
    }
    return null;
  }

  getNorthingControl(): AbstractControl | null {
    if (!this.hasNorthingBinding()) {
      return null;
    }
    if (this.northingControl) {
      return this.northingControl;
    }
    const name = this.mapTool.northing!.trim();
    const locationForm = this.getLocationForm();
    if (locationForm?.controls[name]) {
      this.northingControl = locationForm.controls[name];
      return this.northingControl;
    }
    if (this.ctx?.formMap) {
      for (const form of this.ctx.formMap.values()) {
        if (form instanceof FormGroup && form.controls[name]) {
          this.northingControl = form.controls[name];
          return this.northingControl;
        }
      }
    }
    return null;
  }

  getLocationForm(): FormGroup | null {
    if (this.formGroup) {
      return this.formGroup;
    }

    if (!this.ctx?.formMap) {
      return null;
    }

    let locationForm =
      (this.ctx.formMap.get('capture_event.location') as FormGroup) ||
      (this.ctx.formMap.get('location') as FormGroup) ||
      (this.ctx.formMap.get('event') as FormGroup) ||
      (this.ctx.formMap.get('place') as FormGroup);

    if (!locationForm) {
      const ce = this.ctx.formMap.get('capture_event');
      if (ce instanceof FormGroup && ce.controls['location'] instanceof FormGroup) {
        locationForm = ce.controls['location'] as FormGroup;
      }
    }

    const geomName = this.hasGeometryBinding() ? this.mapTool.geometry!.trim() : null;
    const eastingName = this.hasEastingBinding() ? this.mapTool.easting!.trim() : null;
    const northingName = this.hasNorthingBinding() ? this.mapTool.northing!.trim() : null;

    if (!locationForm) {
      for (const form of this.ctx.formMap.values()) {
        if (form instanceof FormGroup) {
          if (
            (geomName && form.controls[geomName]) ||
            (eastingName && form.controls[eastingName]) ||
            (northingName && form.controls[northingName])
          ) {
            locationForm = form;
            break;
          }
        }
      }
    }

    if (!locationForm && this.ctx.formMap.size > 0) {
      const first = this.ctx.formMap.values().next().value;
      if (first instanceof FormGroup) {
        locationForm = first;
      }
    }

    return locationForm || null;
  }

  private resolveOccurrenceLocationForm(
    occForm: AbstractControl | null | undefined,
  ): UntypedFormGroup | null {
    if (!occForm) {
      return null;
    }
    const nestedLoc = occForm.get('location');
    if (nestedLoc instanceof UntypedFormGroup || (nestedLoc && (nestedLoc as any).controls)) {
      return nestedLoc as UntypedFormGroup;
    }
    return occForm as UntypedFormGroup;
  }

  resolveOccurrencesArray(): UntypedFormArray | null {
    const binding = this.mapTool?.occurrencesBinding?.trim();
    if (binding === 'none') {
      return null;
    }

    if (binding && this.ctx?.formMap) {
      const direct = this.ctx.formMap.get(binding);
      if (direct instanceof UntypedFormArray) {
        return direct;
      }
      const parts = binding.split('.');
      if (parts.length >= 2) {
        let curr: AbstractControl | undefined | null = this.ctx.formMap.get(parts[0]);
        for (let i = 1; i < parts.length && curr; i++) {
          curr = curr.get(parts[i]);
        }
        if (curr instanceof UntypedFormArray || (curr as any)?.controls) {
          return curr as UntypedFormArray;
        }
      }
    }

    const ce = this.ctx?.formMap?.get('capture_event');
    if (ce) {
      const occ = ce.get('occurrences');
      if (occ instanceof UntypedFormArray || (occ as any)?.controls) {
        return occ as UntypedFormArray;
      }
    }

    const parent = this.getLocationForm()?.parent;
    if (parent instanceof FormGroup) {
      const occ = parent.get('occurrences');
      if (occ instanceof UntypedFormArray || (occ as any)?.controls) {
        return occ as UntypedFormArray;
      }
    }

    return null;
  }

  // --- Coordinate / Spatial Reference Helpers ---

  get mapWkid(): number {
    return this.coordSystemMode === 'global' ? 3857 : 2193;
  }

  get mapSpatialReference(): { wkid: number } {
    return { wkid: this.mapWkid };
  }

  wgs84ToMapXY(lng: number, lat: number): [number, number] {
    if (this.coordSystemMode === 'global') {
      const clampedLat = Math.max(-85.05112878, Math.min(85.05112878, lat));
      const [x, y] = webMercatorUtils.lngLatToXY(lng, clampedLat);
      return [x, y];
    }
    const nztm = this.mapService.toNZTM({ lat, lng });
    return [nztm.easting, nztm.northing];
  }

  mapXYToWgs84(x: number, y: number): { lat: number; lng: number } {
    if (this.coordSystemMode === 'global') {
      const [lng, lat] = webMercatorUtils.xyToLngLat(x, y);
      return { lat, lng };
    }
    return this.mapService.toLatLng({ easting: x, northing: y });
  }

  private isGeoWithinNztmBounds(geo: any): boolean {
    const parsed = parseGeoJsonGeometry(geo);
    if (!parsed || !parsed.coordinates) {
      return true;
    }

    const checkCoord = (pt: any): boolean => {
      if (Array.isArray(pt) && pt.length >= 2 && typeof pt[0] === 'number' && typeof pt[1] === 'number') {
        return this.mapService.isWithinNztmBounds(pt[1], pt[0]);
      }
      return true;
    };

    switch (parsed.type) {
      case 'Point':
        return checkCoord(parsed.coordinates);
      case 'MultiPoint':
      case 'LineString':
        return Array.isArray(parsed.coordinates)
          ? parsed.coordinates.every(checkCoord)
          : true;
      case 'MultiLineString':
      case 'Polygon':
        return Array.isArray(parsed.coordinates)
          ? parsed.coordinates.every((ring: any) => Array.isArray(ring) && ring.every(checkCoord))
          : true;
      case 'MultiPolygon':
        return Array.isArray(parsed.coordinates)
          ? parsed.coordinates.every(
              (poly: any) =>
                Array.isArray(poly) &&
                poly.every((ring: any) => Array.isArray(ring) && ring.every(checkCoord)),
            )
          : true;
      default:
        return true;
    }
  }

  hasCoordinatesOutsideNztm(): boolean {
    const items = this.getItems();
    if (items && items.length > 0) {
      const geomAttr = this.mapTool?.geometry || 'geometry';
      const cpAttr = this.mapTool?.centerpoint || 'centerpoint';
      for (const item of items) {
        const geo =
          MapToolComponent.resolveProperty(item, geomAttr) ??
          item.location?.geometry ??
          item.geometry ??
          item.location_geometry;
        if (geo && !this.isGeoWithinNztmBounds(geo)) {
          return true;
        }
        const cp =
          MapToolComponent.resolveProperty(item, cpAttr) ??
          item.location?.centerpoint ??
          item.location_centerpoint ??
          item.centerpoint;
        if (cp && !this.isGeoWithinNztmBounds(cp)) {
          return true;
        }
      }
      return false;
    }

    const locForm = this.getLocationForm();
    if (locForm) {
      const geomName = this.mapTool?.geometry?.trim() || 'geometry';
      const cpName = this.mapTool?.centerpoint?.trim() || 'centerpoint';
      const locGeo = locForm.get(geomName)?.value;
      const locCp = locForm.get(cpName)?.value;
      if ((locGeo && !this.isGeoWithinNztmBounds(locGeo)) || (locCp && !this.isGeoWithinNztmBounds(locCp))) {
        return true;
      }
    }

    const occArray = this.resolveOccurrencesArray();
    if (occArray) {
      for (const ctrl of occArray.controls) {
        const occLocForm = this.resolveOccurrenceLocationForm(ctrl);
        const geo = occLocForm?.get('geometry')?.value;
        const cp = occLocForm?.get('centerpoint')?.value;
        if ((geo && !this.isGeoWithinNztmBounds(geo)) || (cp && !this.isGeoWithinNztmBounds(cp))) {
          return true;
        }
      }
    }

    return false;
  }

  private syncCoordSystemWithData(zoomIfChanged = true): boolean {
    const hasOutsideData = this.hasCoordinatesOutsideNztm();
    if (hasOutsideData) {
      if (this.coordSystemMode !== 'global' && this.mapView && !this.isRebuildingMap) {
        this.rebuildMapForCoordSystem('global', zoomIfChanged);
        return true;
      }
      return false;
    }

    if (this.coordSystemMode === 'global' && this.mapView && !this.isRebuildingMap) {
      if (zoomIfChanged || this.isCurrentExtentWithinBounds('enter-nztm')) {
        this.rebuildMapForCoordSystem('nztm', zoomIfChanged);
        return true;
      }
    }
    return false;
  }

  private isCurrentExtentWithinBounds(mode: 'leave-nztm' | 'enter-nztm'): boolean {
    const view = this.mapView;
    const extent = view?.extent;
    if (!view || !extent) {
      return true;
    }

    const { xmin, ymin, xmax, ymax } = extent;
    if (![xmin, ymin, xmax, ymax].every((v) => typeof v === 'number' && Number.isFinite(v))) {
      return false;
    }

    const width = Math.abs(xmax - xmin);
    const height = Math.abs(ymax - ymin);
    if (width === 0 || height === 0) {
      return true;
    }

    if (this.coordSystemMode === 'nztm') {
      if (width > 2_600_000 || height > 3_800_000) {
        return false;
      }
    } else {
      if (mode === 'enter-nztm') {
        if (
          width > 1_900_000 ||
          height > 2_800_000 ||
          (typeof view.scale === 'number' && Number.isFinite(view.scale) && view.scale > 5_500_000)
        ) {
          return false;
        }
      } else if (width > 3_400_000 || height > 5_300_000) {
        return false;
      }
    }

    const midX = (xmin + xmax) / 2;
    const midY = (ymin + ymax) / 2;
    const samplePoints: [number, number][] = [
      [xmin, ymin],
      [midX, ymin],
      [xmax, ymin],
      [xmin, midY],
      [midX, midY],
      [xmax, midY],
      [xmin, ymax],
      [midX, ymax],
      [xmax, ymax],
    ];

    for (const [x, y] of samplePoints) {
      if (this.coordSystemMode === 'nztm') {
        if (x < -1_500_000 || x > 4_800_000 || y < 2_500_000 || y > 8_000_000) {
          return false;
        }
      }
      try {
        const wgs = this.mapXYToWgs84(x, y);
        if (!wgs || !Number.isFinite(wgs.lat) || !Number.isFinite(wgs.lng)) {
          return false;
        }
        const inBounds =
          mode === 'enter-nztm'
            ? this.mapService.isWithinNztmReturnBounds(wgs.lat, wgs.lng)
            : this.mapService.isWithinNztmBounds(wgs.lat, wgs.lng);
        if (!inBounds) {
          return false;
        }
      } catch {
        return false;
      }
    }

    return true;
  }

  private captureCurrentCamera(): PreservedMapCamera | null {
    const view = this.mapView;
    if (!view || !view.center) {
      return null;
    }

    let lat = -41.20588830649284;
    let lng = 174.91502957335638;
    try {
      const wgs = this.mapXYToWgs84(view.center.x, view.center.y);
      if (wgs && Number.isFinite(wgs.lat) && Number.isFinite(wgs.lng)) {
        lat = Math.max(-85, Math.min(85, wgs.lat));
        lng = ((((wgs.lng + 180) % 360) + 360) % 360) - 180;
      }
    } catch {
      // Keep fallback center
    }

    const scale =
      typeof view.scale === 'number' && Number.isFinite(view.scale) && view.scale > 0
        ? view.scale
        : undefined;

    return { lat, lng, scale };
  }

  private convertScaleForCoordMode(
    scale: number | undefined,
    lat: number,
    fromMode: 'nztm' | 'global',
    toMode: 'nztm' | 'global',
  ): number | undefined {
    if (!scale || !Number.isFinite(scale) || scale <= 0 || fromMode === toMode) {
      return scale;
    }
    const cosLat = Math.max(
      0.25,
      Math.cos((Math.max(-75, Math.min(75, lat)) * Math.PI) / 180),
    );
    return toMode === 'global' ? scale / cosLat : scale * cosLat;
  }

  private syncCoordSystemWithViewport(): void {
    if (
      this.editorMode ||
      this.isRebuildingMap ||
      !this.isViewReadyForViewportSync ||
      !this.mapView?.ready ||
      !this.mapView?.extent ||
      this.mapView.navigating ||
      this.pendingGoToCount > 0
    ) {
      return;
    }

    if (this.coordSystemMode === 'nztm') {
      if (!this.isCurrentExtentWithinBounds('leave-nztm')) {
        this.rebuildMapForCoordSystem('global', false, true);
      }
    } else if (
      !this.hasCoordinatesOutsideNztm() &&
      this.isCurrentExtentWithinBounds('enter-nztm')
    ) {
      this.rebuildMapForCoordSystem('nztm', false, true);
    }
  }

  private executeGoTo(target: any, options?: any): void {
    if (!this.mapView) {
      return;
    }
    this.pendingGoToCount++;
    this.mapView
      .goTo(target, options)
      .catch(() => {})
      .finally(() => {
        this.pendingGoToCount = Math.max(0, this.pendingGoToCount - 1);
        if (this.pendingGoToCount === 0 && this.mapView?.stationary && !this.mapView?.navigating) {
          this.ngZone.run(() => {
            this.syncCoordSystemWithViewport();
          });
        }
      });
  }

  private rebuildMapForCoordSystem(
    newMode: 'nztm' | 'global',
    zoomToFeatures = true,
    preserveCamera = false,
  ): void {
    if (!this.mapContainer?.nativeElement || this.isRebuildingMap) {
      return;
    }
    this.isRebuildingMap = true;
    const savedActiveTarget = this.mapCoordinator?.activeTarget() ?? null;
    const savedPhase = this.mapCoordinator?.editPhase() ?? 'idle';
    const savedDrawTool = this.mapCoordinator?.activeDrawTool() ?? null;
    const savedEditKind = this.activeEditKind;
    const savedExpandExpanded = !!this.expandWidget?.expanded;
    for (const ref of this.referenceFeatureLayers) {
      this.referenceLayerVisibility[ref.config.id] = ref.layer.visible;
    }

    let preservedCamera: PreservedMapCamera | null = null;
    if (preserveCamera) {
      const rawCamera = this.captureCurrentCamera();
      if (rawCamera) {
        preservedCamera = {
          lat: rawCamera.lat,
          lng: rawCamera.lng,
          scale: this.convertScaleForCoordMode(
            rawCamera.scale,
            rawCamera.lat,
            this.coordSystemMode,
            newMode,
          ),
        };
      }
    }

    try {
      this.cleanupEsriResources();
      this.coordSystemMode = newMode;
      this.hasInitializedView = !zoomToFeatures;
      this.initMap(zoomToFeatures, preservedCamera, () => {
        if (savedExpandExpanded && this.expandWidget) {
          this.expandWidget.expanded = true;
        }
        // Re-open active sketch if the user was actively editing a target
        if (savedActiveTarget && savedPhase !== 'idle' && this.isEditMode) {
          this.activeEditKind = savedEditKind;
          if (savedPhase === 'awaiting-centerpoint') {
            this.mapCoordinator?.setPhase('awaiting-centerpoint');
          } else if (savedPhase === 'drawing' && savedDrawTool) {
            this.sketch?.create(savedDrawTool).catch(() => {});
          } else if (savedEditKind === 'centerpoint') {
            const cpVal = parseGeoJsonGeometry(
              savedActiveTarget.formGroup?.get(savedActiveTarget.centerpointAttr)?.value,
            );
            if (cpVal && cpVal.type === 'Point') {
              const pt = this.geoJsonToEsriGeometry(cpVal) as Point | null;
              if (pt) {
                this.commitCenterpointAndEnterPinAdjust(savedActiveTarget, cpVal, pt);
              }
            }
          } else {
            const preferredTool = savedPhase === 'quick-move' ? 'move' : undefined;
            this.loadActiveTargetIntoSketch(savedActiveTarget, preferredTool);
          }
        }
      });
    } finally {
      this.isRebuildingMap = false;
      this.cdr.markForCheck();
    }
  }

  // --- Map Initialization ---

  private initMap(
    initialLoad = true,
    preservedCamera: PreservedMapCamera | null = null,
    onReady?: () => void,
  ): void {
    if (!this.mapContainer?.nativeElement) {
      return;
    }

    this.isViewReadyForViewportSync = false;

    const topoUrl =
      this.coordSystemMode === 'global' ? WORLD_TOPO_MAP_SERVICE_URL : LINZ_MAP_SERVICE_URL;
    const satUrl =
      this.coordSystemMode === 'global' ? WORLD_IMAGERY_MAP_SERVICE_URL : SATELLITE_MAP_SERVICE_URL;

    this.topoLayer = new TileLayer({
      url: topoUrl,
      title: this.coordSystemMode === 'global' ? 'World Topo' : 'LINZ Topo',
      visible: this.activeBasemap === 'topo',
    });
    this.tileLayer = this.topoLayer;

    this.satelliteLayer = new TileLayer({
      url: satUrl,
      title: this.coordSystemMode === 'global' ? 'World Imagery' : 'Satellite',
      visible: this.activeBasemap === 'satellite',
    });

    this.leaderGraphicsLayer = new GraphicsLayer({ id: 'leader-graphics-layer' });
    this.eventGraphicsLayer = new GraphicsLayer({ id: 'event-graphics-layer' });
    this.occurrenceGraphicsLayer = new GraphicsLayer({ id: 'occurrence-graphics-layer' });
    this.activeEditLayer = new GraphicsLayer({ id: 'active-edit-layer' });
    this.graphicsLayer = this.eventGraphicsLayer;

    this.map = new EsriMap({
      layers: [
        this.topoLayer,
        this.satelliteLayer,
        this.leaderGraphicsLayer,
        this.eventGraphicsLayer,
        this.occurrenceGraphicsLayer,
        this.activeEditLayer,
      ],
    });

    const centerLat = preservedCamera
      ? preservedCamera.lat
      : this.coordSystemMode === 'global'
        ? 20
        : -41.20588830649284;
    const centerLng = preservedCamera
      ? preservedCamera.lng
      : this.coordSystemMode === 'global'
        ? 0
        : 174.91502957335638;
    const [initX, initY] = this.wgs84ToMapXY(centerLng, centerLat);

    const viewProperties: any = {
      container: this.mapContainer.nativeElement,
      map: this.map,
      center: new Point({
        x: initX,
        y: initY,
        spatialReference: this.mapSpatialReference,
      }),
      attributionVisible: false,
    };

    if (
      preservedCamera &&
      typeof preservedCamera.scale === 'number' &&
      Number.isFinite(preservedCamera.scale) &&
      preservedCamera.scale > 0
    ) {
      viewProperties.scale = preservedCamera.scale;
    } else {
      viewProperties.zoom = this.coordSystemMode === 'global' ? 2 : this.zoom;
    }

    this.mapView = new MapView(viewProperties);

    this.mapView.attributionVisible = false;
    this.mapView.ui.components = ['zoom'];

    this.initReferenceLayers();

    this.attributionHandle = reactiveUtils.watch(
      () => this.mapView?.attributionItems,
      (items) => {
        this.ngZone.run(() => {
          if (!items || items.length === 0) {
            this.attributionService.setAttribution(null);
            return;
          }
          const credits = items.map((item: any) => item.text).join(' | ');
          this.attributionService.setAttribution(`Powered by Esri | ${credits}`);
        });
      },
      { initial: true },
    );

    this.viewStationaryHandle = reactiveUtils.watch(
      () => this.mapView?.stationary,
      (stationary) => {
        if (!stationary) {
          return;
        }
        this.ngZone.run(() => {
          if (this.occurrenceAnchors.length > 1) {
            this.updateOccurrenceBadges();
          }
          this.syncCoordSystemWithViewport();
        });
      },
    );

    this.mapView.on('click', (event: any) => {
      this.ngZone.run(() => {
        this.onMapClick(event);
      });
    });

    this.mapView.when(() => {
      this.ngZone.run(() => {
        this.configureDrawDoubleClickTiming();
        this.updateMapLocation(initialLoad, !preservedCamera);
        if (this.ctx && this.ctx.mode === 'edit') {
          this.initSketch();
        }
        if (onReady) {
          onReady();
        }
        if (this.pendingPanRequest) {
          const pending = this.pendingPanRequest;
          this.pendingPanRequest = null;
          this.panMapToTarget(pending.target, !!pending.force, false);
        }
        this.isViewReadyForViewportSync = true;
      });
    });

    if (this.mapView?.popup && typeof (this.mapView.popup as any).on === 'function') {
      (this.mapView.popup as any).on('trigger-action', (event: any) => {
        if (event.action && event.action.id === 'view-details') {
          const item = this.mapView?.popup?.selectedFeature?.attributes;
          if (item) {
            const url = this.resolveDetailsUrl(item);
            if (url) {
              this.ngZone.run(() => {
                this.router.navigateByUrl(url);
              });
            }
          }
        }
      });
    }

    if (!this.globalClickListener) {
      this.globalClickListener = (event: MouseEvent) => {
        const target = event.target as HTMLElement;
        const el = target?.closest?.('[data-url], [data-entity-id]') as HTMLElement | null;
        if (el) {
          const directUrl = el.getAttribute('data-url');
          if (directUrl) {
            event.preventDefault();
            event.stopPropagation();
            this.ngZone.run(() => {
              this.router.navigateByUrl(directUrl);
            });
            return;
          }
          const metaEntity = el.getAttribute('data-meta-entity') || this.getMetaEntityName();
          const entityId = el.getAttribute('data-entity-id');
          if (metaEntity && entityId) {
            event.preventDefault();
            event.stopPropagation();
            this.ngZone.run(() => {
              this.router.navigateByUrl(`/data/${metaEntity}/view/${entityId}`);
            });
          }
        }
      };
      window.addEventListener('click', this.globalClickListener, { capture: true });
    }
  }

  private initSketch(): void {
    if (!this.mapView || !this.activeEditLayer) {
      return;
    }

    this.sketch = new Sketch({
      view: this.mapView,
      layer: this.activeEditLayer,
      creationMode: 'update',
      visibleElements: {
        createTools: {
          point: true,
          polyline: true,
          polygon: true,
          circle: false,
          rectangle: false,
          multipoint: false,
        },
        selectionTools: {
          'lasso-selection': false,
          'rectangle-selection': false,
        },
        settingsMenu: false,
      },
    });

    const pointSymbol = new SimpleMarkerSymbol({
      style: 'circle',
      color: '#ff2dc0',
      size: 13,
      outline: { color: '#ffffff', width: 2 },
    });

    const polylineSymbol = new SimpleLineSymbol({
      color: '#ff2dc0',
      width: 3,
    });

    const polygonSymbol = new SimpleFillSymbol({
      color: [255, 45, 192, 0.28],
      outline: { color: '#ff2dc0', width: 3 },
    });

    this.sketch.viewModel.pointSymbol = pointSymbol;
    this.sketch.viewModel.polylineSymbol = polylineSymbol;
    this.sketch.viewModel.polygonSymbol = polygonSymbol;
    this.sketch.viewModel.activeFillSymbol = polygonSymbol;

    this.mapView.ui.add(this.sketch, 'top-right');

    this.immediateClickDrawHandle?.remove();
    this.immediateClickDrawHandle = this.mapView.on('immediate-click', (event: any) => {
      if (this.hasConfiguredImmediateDoubleClick || !this.sketch) {
        return;
      }
      const tool = this.sketch.activeTool;
      if (tool !== 'polyline' && tool !== 'polygon') {
        this.lastDrawClick = null;
        return;
      }
      const now = Date.now();
      const x = typeof event?.x === 'number' ? event.x : 0;
      const y = typeof event?.y === 'number' ? event.y : 0;
      const prev = this.lastDrawClick;
      if (
        prev &&
        now - prev.time <= DRAW_DOUBLE_CLICK_DELAY_MS &&
        Math.abs(x - prev.x) + Math.abs(y - prev.y) <= DRAW_DOUBLE_CLICK_DISTANCE_PX
      ) {
        this.lastDrawClick = null;
        event.stopPropagation?.();
        this.ngZone.run(() => {
          this.sketch?.complete();
        });
        return;
      }
      this.lastDrawClick = { x, y, time: now };
    });

    this.sketch.on('create', (event: any) => {
      this.ngZone.run(() => {
        if (this.isSwitchingSketch) {
          return;
        }

        if (event.state === 'start') {
          this.ensureActiveTarget();
          this.activeEditKind = 'geometry';
          const toolName = event.tool as MapDrawTool;
          if (toolName === 'point' || toolName === 'polyline' || toolName === 'polygon') {
            this.mapCoordinator?.startDraw(toolName);
          }
        }

        if (event.state === 'complete' && event.graphic) {
          this.lastDrawClick = null;
          const target = this.ensureActiveTarget();
          const others =
            this.activeEditLayer?.graphics.filter((g) => g !== event.graphic).toArray() || [];
          if (others.length > 0) {
            this.activeEditLayer?.removeMany(others);
          }

          const createdType = event.graphic.geometry?.type;
          this.saveGraphicToTarget(event.graphic, target, true);

          if (createdType === 'polygon') {
            // Keep the Polygon visible underneath while waiting for Step 2 click
            this.isSwitchingSketch = true;
            try {
              this.activeEditLayer?.removeAll();
            } finally {
              this.isSwitchingSketch = false;
            }
            this.mapCoordinator?.setPhase('awaiting-centerpoint');
            this.renderAllFeatures(false);
          } else {
            this.mapCoordinator?.setPhase('updating');
            this.renderAllFeatures(false);
          }
          this.cdr.markForCheck();
        }

        if (event.state === 'cancel') {
          this.lastDrawClick = null;
          if (this.mapCoordinator?.editPhase() === 'drawing') {
            this.mapCoordinator?.setPhase('updating');
          }
          this.cdr.markForCheck();
        }
      });
    });

    this.sketch.on('update', (event: any) => {
      this.ngZone.run(() => {
        if (this.isSwitchingSketch || event.state === 'start') {
          return;
        }
        if (event.graphics?.length > 0) {
          const target = this.ensureActiveTarget();
          if (this.activeEditKind === 'centerpoint') {
            this.saveCenterpointGraphicToTarget(event.graphics[0], target);
          } else {
            this.saveGraphicToTarget(event.graphics[0], target, false);
          }
        }
      });
    });

    this.sketch.on('delete', () => {
      this.ngZone.run(() => {
        if (this.isSwitchingSketch) {
          return;
        }
        const target = this.mapCoordinator?.activeTarget();
        if (target) {
          this.clearTargetCoordinates(target);
        } else {
          this.clearCoordinates();
        }
      });
    });
  }

  /**
   * ArcGIS defaults ImmediateDoubleClick to 250ms, which is faster than a typical
   * desktop double-click. Widening only the immediate-double-click recognizer keeps
   * single-click responsiveness unchanged while making line/polygon completion reliable.
   */
  private configureDrawDoubleClickTiming(): void {
    const handlers = (this.mapView as any)?.inputManager?._inputManager?._handlers;
    if (!Array.isArray(handlers)) {
      return;
    }
    let configured = false;
    for (const entry of handlers) {
      const handler = entry?.handler;
      const outgoing = handler?.outgoingEventTypes;
      if (
        Array.isArray(outgoing) &&
        outgoing.includes('immediate-double-click') &&
        handler?._parameters &&
        typeof handler._parameters === 'object'
      ) {
        handler._parameters.maximumDoubleClickDelay = DRAW_DOUBLE_CLICK_DELAY_MS;
        handler._parameters.maximumDoubleTouchDelay = DRAW_DOUBLE_TOUCH_DELAY_MS;
        handler._parameters.maximumDoubleClickDistance = DRAW_DOUBLE_CLICK_DISTANCE_PX;
        configured = true;
      }
    }
    this.hasConfiguredImmediateDoubleClick = configured;
  }

  private ensureActiveTarget(): MapEditTarget | null {
    const current = this.mapCoordinator?.activeTarget();
    if (current) {
      return current;
    }
    const locForm = this.getLocationForm() as UntypedFormGroup | null;
    if (!locForm) {
      return null;
    }
    const target = resolveTargetFromFormGroup(
      locForm,
      this.mapTool?.geometry?.trim() || 'geometry',
      this.mapTool?.centerpoint?.trim() || 'centerpoint',
    );
    if (target && this.mapCoordinator) {
      this.mapCoordinator.activeTarget.set(target);
    }
    return target;
  }

  private cancelSketchSafely(): void {
    this.isSwitchingSketch = true;
    try {
      if (this.sketch) {
        this.sketch.cancel();
      }
      this.activeEditLayer?.removeAll();
    } catch {
      // ignore sketch cancel errors when idle
    } finally {
      this.isSwitchingSketch = false;
    }
  }

  private initCoordinatorListeners(): void {
    if (!this.mapCoordinator) {
      return;
    }

    this.mapCoordinator.editRequest$
      .pipe(takeUntil(this.destroy$))
      .subscribe((req: MapEditRequest) => {
        this.handleCoordinatorEditRequest(req);
      });

    this.mapCoordinator.panToTarget$
      .pipe(takeUntil(this.destroy$))
      .subscribe((req: MapPanRequest) => {
        if (
          req.force &&
          this.mapCoordinator?.isTargetActive(req.target.formGroup, req.target.geometryAttr) &&
          this.activeEditKind === 'geometry' &&
          this.sketch
        ) {
          this.cancelSketchSafely();
          this.mapCoordinator.setPhase('updating');
          this.loadActiveTargetIntoSketch(req.target);
        }
        this.panMapToTarget(req.target, !!req.force);
      });

    this.mapCoordinator.cancelEdit$
      .pipe(takeUntil(this.destroy$))
      .subscribe(() => {
        this.activeEditKind = 'geometry';
        this.cancelSketchSafely();
        this.renderAllFeatures(false);
        this.cdr.markForCheck();
      });
  }

  private handleCoordinatorEditRequest(req: MapEditRequest): void {
    if (this.editorMode || !this.mapView) {
      return;
    }

    this.cancelSketchSafely();
    this.syncCoordSystemWithData(false);

    if (req.mode === 'centerpoint') {
      this.activeEditKind = 'centerpoint';
      this.panMapToTarget(req.target);
      this.renderAllFeatures(false);
      this.cdr.markForCheck();
      return;
    }

    this.activeEditKind = 'geometry';
    this.panMapToTarget(req.target);

    const geomVal = parseGeoJsonGeometry(req.target.formGroup?.get(req.target.geometryAttr)?.value);
    if (geomVal && geomVal.coordinates && !req.drawTool) {
      this.loadActiveTargetIntoSketch(req.target);
    } else {
      const tool: MapDrawTool = req.drawTool || 'point';
      this.mapCoordinator?.startDraw(tool);
      this.renderAllFeatures(false);
      this.sketch?.create(tool).catch(() => {});
    }
    this.cdr.markForCheck();
  }

  private loadActiveTargetIntoSketch(
    target: MapEditTarget,
    preferredUpdateTool?: 'reshape' | 'move',
  ): void {
    if (!this.sketch || !this.activeEditLayer) {
      return;
    }
    const geomVal = parseGeoJsonGeometry(target.formGroup?.get(target.geometryAttr)?.value);
    if (!geomVal) {
      return;
    }

    const esriGeom = this.geoJsonToEsriGeometry(geomVal);
    if (!esriGeom) {
      return;
    }

    const symbol = this.getActiveEditSymbolForType(esriGeom.type);
    const editGraphic = new Graphic({ geometry: esriGeom, symbol });

    this.isSwitchingSketch = true;
    try {
      this.activeEditLayer.removeAll();
      this.activeEditLayer.add(editGraphic);
    } finally {
      this.isSwitchingSketch = false;
    }

    this.renderAllFeatures(false);

    const updateTool =
      preferredUpdateTool || (esriGeom.type === 'point' ? 'move' : 'reshape');

    this.sketch
      .update([editGraphic], { tool: updateTool, toggleToolOnClick: false })
      .catch(() => {});
  }

  private getActiveEditSymbolForType(esriGeomType: string): any {
    if (esriGeomType === 'point' || esriGeomType === 'multipoint') {
      return new SimpleMarkerSymbol({
        style: 'circle',
        color: '#ff2dc0',
        size: 13,
        outline: { color: '#ffffff', width: 2 },
      });
    }
    if (esriGeomType === 'polyline') {
      return new SimpleLineSymbol({
        color: '#ff2dc0',
        width: 3.5,
      });
    }
    return new SimpleFillSymbol({
      color: [255, 45, 192, 0.28],
      outline: { color: '#ff2dc0', width: 3 },
    });
  }

  // --- Target Banner Actions ---

  startBannerDraw(tool: MapDrawTool): void {
    if (!this.sketch || !this.mapCoordinator) {
      return;
    }
    this.activeEditKind = 'geometry';
    this.cancelSketchSafely();
    this.mapCoordinator.startDraw(tool);
    this.renderAllFeatures(false);
    this.sketch.create(tool).catch(() => {});
    this.cdr.markForCheck();
  }

  toggleMoveMode(): void {
    const active = this.mapCoordinator?.activeTarget();
    if (!active || !this.sketch) {
      return;
    }
    const isCurrentlyMove = this.mapCoordinator?.editPhase() === 'quick-move';
    this.cancelSketchSafely();

    if (isCurrentlyMove) {
      this.mapCoordinator?.setPhase('updating');
      this.loadActiveTargetIntoSketch(active, undefined);
    } else {
      this.mapCoordinator?.setPhase('quick-move');
      this.loadActiveTargetIntoSketch(active, 'move');
    }
    this.cdr.markForCheck();
  }

  startActiveTargetCenterpoint(): void {
    const active = this.mapCoordinator?.activeTarget();
    if (!active) {
      return;
    }
    this.cancelSketchSafely();
    this.activeEditKind = 'centerpoint';
    this.mapCoordinator?.setPhase('awaiting-centerpoint');
    this.renderAllFeatures(false);
    this.cdr.markForCheck();
  }

  suggestInteriorCenterpoint(): void {
    const active = this.mapCoordinator?.activeTarget();
    if (!active) {
      return;
    }
    const geomVal = parseGeoJsonGeometry(active.formGroup?.get(active.geometryAttr)?.value);
    if (!geomVal) {
      return;
    }
    const esriGeom = this.geoJsonToEsriGeometry(geomVal);
    if (!esriGeom) {
      return;
    }
    const labelPt = labelPointOperator.execute(esriGeom as any);
    if (!labelPt) {
      return;
    }
    const wgs = this.mapXYToWgs84(labelPt.x, labelPt.y);
    const pointGeoJson: GeoJsonPoint = {
      type: 'Point',
      coordinates: [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))],
    };
    this.commitCenterpointAndEnterPinAdjust(active, pointGeoJson, labelPt);
  }

  skipPolygonCenterpoint(): void {
    this.doneEditingTarget();
  }

  clearActiveTarget(): void {
    const active = this.mapCoordinator?.activeTarget();
    this.cancelSketchSafely();
    if (active) {
      this.clearTargetCoordinates(active);
      this.mapCoordinator?.setPhase('drawing');
      this.mapCoordinator?.activeDrawTool.set(null);
    } else {
      this.clearCoordinates();
    }
    this.cdr.markForCheck();
  }

  doneEditingTarget(): void {
    this.activeEditKind = 'geometry';
    this.isSwitchingSketch = true;
    try {
      if (this.sketch && (this.sketch.activeTool || this.sketch.updateGraphics?.length > 0)) {
        this.sketch.complete();
      }
      this.activeEditLayer?.removeAll();
    } catch {
      try {
        this.sketch?.cancel();
      } catch {
        // ignore
      }
    } finally {
      this.isSwitchingSketch = false;
    }
    this.mapCoordinator?.exitEdit();
    this.renderAllFeatures(false);
    this.cdr.markForCheck();
  }

  private commitCenterpointAndEnterPinAdjust(
    target: MapEditTarget,
    pointGeoJson: GeoJsonPoint,
    mapPoint: Point,
  ): void {
    const cpCtrl = target.formGroup?.get(target.centerpointAttr);
    this.isInternalMapUpdate = true;
    try {
      if (cpCtrl) {
        cpCtrl.patchValue(pointGeoJson);
        cpCtrl.markAsDirty();
        cpCtrl.updateValueAndValidity();
      }
    } finally {
      this.isInternalMapUpdate = false;
    }

    this.activeEditKind = 'centerpoint';
    this.mapCoordinator?.setPhase('updating');
    this.renderAllFeatures(false);

    if (this.sketch && this.activeEditLayer) {
      const pinGraphic = new Graphic({
        geometry: new Point({
          x: mapPoint.x,
          y: mapPoint.y,
          spatialReference: this.mapSpatialReference,
        }),
        symbol: new SimpleMarkerSymbol({
          style: 'circle',
          color: '#ff2dc0',
          size: 14,
          outline: { color: '#ffffff', width: 2.5 },
        }),
      });
      this.isSwitchingSketch = true;
      try {
        this.activeEditLayer.removeAll();
        this.activeEditLayer.add(pinGraphic);
      } finally {
        this.isSwitchingSketch = false;
      }
      this.sketch
        .update([pinGraphic], { tool: 'move', toggleToolOnClick: false })
        .catch(() => {});
    }
    this.cdr.markForCheck();
  }

  // --- Saving Graphics to Target FormGroup ---

  private saveCenterpointGraphicToTarget(graphic: Graphic, target: MapEditTarget | null): void {
    const geom = graphic.geometry;
    if (!geom || geom.type !== 'point') {
      return;
    }
    const pt = geom as Point;
    const wgs = this.mapXYToWgs84(pt.x, pt.y);
    const pointGeoJson: GeoJsonPoint = {
      type: 'Point',
      coordinates: [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))],
    };

    const formGroup = target?.formGroup || this.getLocationForm();
    const cpAttr = target?.centerpointAttr || this.mapTool?.centerpoint?.trim() || 'centerpoint';
    const cpCtrl = formGroup?.get(cpAttr);

    this.isInternalMapUpdate = true;
    try {
      if (cpCtrl) {
        cpCtrl.patchValue(pointGeoJson);
        cpCtrl.markAsDirty();
        cpCtrl.updateValueAndValidity();
      }
      this.renderAllFeatures(false);
    } finally {
      this.isInternalMapUpdate = false;
      this.cdr.markForCheck();
    }
  }

  private saveGraphicToTarget(
    graphic: Graphic,
    target: MapEditTarget | null,
    isNewCreation: boolean,
  ): void {
    const geom = graphic.geometry;
    if (!geom) {
      return;
    }

    const formGroup = target?.formGroup || this.getLocationForm();
    const geomAttr = target?.geometryAttr || this.mapTool?.geometry?.trim() || 'geometry';
    const cpAttr = target?.centerpointAttr || this.mapTool?.centerpoint?.trim() || 'centerpoint';

    const geomCtrl = formGroup?.get(geomAttr) || this.getGeometryControl();
    const cpCtrl = formGroup?.get(cpAttr) || this.getCenterpointControl();
    const isEventTarget = !target || target.kind === 'event';
    const eastingCtrl = isEventTarget ? this.getEastingControl() : null;
    const northingCtrl = isEventTarget ? this.getNorthingControl() : null;

    this.isInternalMapUpdate = true;
    try {
      if (geom.type === 'point') {
        const pt = geom as Point;
        const wgs = this.mapXYToWgs84(pt.x, pt.y);
        const pointGeoJson: GeoJsonPoint = {
          type: 'Point',
          coordinates: [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))],
        };

        if (geomCtrl) {
          geomCtrl.patchValue(pointGeoJson);
          geomCtrl.markAsDirty();
          geomCtrl.updateValueAndValidity();
        }
        if (cpCtrl) {
          cpCtrl.patchValue({
            type: 'Point',
            coordinates: [...pointGeoJson.coordinates] as [number, number],
          });
          cpCtrl.markAsDirty();
          cpCtrl.updateValueAndValidity();
        }
        if (eastingCtrl && northingCtrl && this.mapService.isWithinNztmBounds(wgs.lat, wgs.lng)) {
          const nztm = this.mapService.toNZTM(wgs);
          eastingCtrl.patchValue(Math.round(nztm.easting));
          northingCtrl.patchValue(Math.round(nztm.northing));
          eastingCtrl.markAsDirty();
          northingCtrl.markAsDirty();
          eastingCtrl.updateValueAndValidity();
          northingCtrl.updateValueAndValidity();
        }
        if (isEventTarget) {
          this.clearLocationControl();
        }
        this.hasMarker = true;
      } else if (geom.type === 'multipoint') {
        const mp = geom as Multipoint;
        if (mp.points && mp.points.length > 0) {
          const coordinates = mp.points.map((p) => {
            const wgs = this.mapXYToWgs84(p[0], p[1]);
            return [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))];
          });
          const multiPointGeoJson = {
            type: 'MultiPoint',
            coordinates,
          };

          if (geomCtrl) {
            geomCtrl.patchValue(multiPointGeoJson);
            geomCtrl.markAsDirty();
            geomCtrl.updateValueAndValidity();
          }
          if (cpCtrl) {
            const sumLng = coordinates.reduce((acc, c) => acc + c[0], 0);
            const sumLat = coordinates.reduce((acc, c) => acc + c[1], 0);
            cpCtrl.patchValue({
              type: 'Point',
              coordinates: [
                Number((sumLng / coordinates.length).toFixed(7)),
                Number((sumLat / coordinates.length).toFixed(7)),
              ],
            });
            cpCtrl.markAsDirty();
            cpCtrl.updateValueAndValidity();
          }
          if (eastingCtrl && northingCtrl) {
            eastingCtrl.patchValue(null);
            northingCtrl.patchValue(null);
            eastingCtrl.markAsDirty();
            northingCtrl.markAsDirty();
            eastingCtrl.updateValueAndValidity();
            northingCtrl.updateValueAndValidity();
          }
          if (isEventTarget) {
            this.clearLocationControl();
          }
          this.hasMarker = true;
        }
      } else if (geom.type === 'polyline') {
        const pl = geom as Polyline;
        if (pl.paths?.[0]) {
          const coordinates = pl.paths[0].map((p) => {
            const wgs = this.mapXYToWgs84(p[0], p[1]);
            return [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))];
          });
          const lineGeoJson = {
            type: 'LineString',
            coordinates,
          };

          if (geomCtrl) {
            geomCtrl.patchValue(lineGeoJson);
            geomCtrl.markAsDirty();
            geomCtrl.updateValueAndValidity();
          }
          if (cpCtrl) {
            const midpoint = this.mapService.calculateLineMidpoint(coordinates);
            cpCtrl.patchValue(midpoint);
            cpCtrl.markAsDirty();
            cpCtrl.updateValueAndValidity();
          }
          if (eastingCtrl && northingCtrl) {
            eastingCtrl.patchValue(null);
            northingCtrl.patchValue(null);
            eastingCtrl.markAsDirty();
            northingCtrl.markAsDirty();
            eastingCtrl.updateValueAndValidity();
            northingCtrl.updateValueAndValidity();
          }
          if (isEventTarget) {
            this.clearLocationControl();
          }
          this.hasMarker = true;
        }
      } else if (geom.type === 'polygon') {
        const pg = geom as Polygon;
        if (pg.rings) {
          const coordinates = pg.rings.map((ring) => {
            const pts = ring.map((p) => {
              const wgs = this.mapXYToWgs84(p[0], p[1]);
              return [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))];
            });
            if (pts.length > 0) {
              const first = pts[0];
              const last = pts[pts.length - 1];
              if (first[0] !== last[0] || first[1] !== last[1]) {
                pts.push([first[0], first[1]]);
              }
            }
            return pts;
          });

          const polyGeoJson = {
            type: 'Polygon',
            coordinates,
          };

          if (geomCtrl) {
            geomCtrl.patchValue(polyGeoJson);
            geomCtrl.markAsDirty();
            geomCtrl.updateValueAndValidity();
          }
          // When drawing a brand new Polygon, clear stale centerpoint so Step 2 prompts cleanly.
          // When reshaping an existing Polygon, preserve the user's manual centerpoint.
          if (isNewCreation && cpCtrl && cpCtrl.value !== null) {
            cpCtrl.patchValue(null);
            cpCtrl.markAsDirty();
            cpCtrl.updateValueAndValidity();
          }
          if (eastingCtrl && northingCtrl) {
            eastingCtrl.patchValue(null);
            northingCtrl.patchValue(null);
            eastingCtrl.markAsDirty();
            northingCtrl.markAsDirty();
            eastingCtrl.updateValueAndValidity();
            northingCtrl.updateValueAndValidity();
          }
          if (isEventTarget) {
            this.clearLocationControl();
          }
          this.hasMarker = true;
        }
      }
    } finally {
      this.isInternalMapUpdate = false;
      this.cdr.markForCheck();
    }
  }

  private clearTargetCoordinates(target: MapEditTarget): void {
    const geomCtrl = target.formGroup?.get(target.geometryAttr);
    const cpCtrl = target.formGroup?.get(target.centerpointAttr);
    const isEventTarget = target.kind === 'event';
    const eastingCtrl = isEventTarget ? this.getEastingControl() : null;
    const northingCtrl = isEventTarget ? this.getNorthingControl() : null;

    this.isInternalMapUpdate = true;
    try {
      if (geomCtrl) {
        geomCtrl.patchValue(null);
        geomCtrl.markAsDirty();
        geomCtrl.updateValueAndValidity();
      }
      if (cpCtrl) {
        cpCtrl.patchValue(null);
        cpCtrl.markAsDirty();
        cpCtrl.updateValueAndValidity();
      }
      if (eastingCtrl) {
        eastingCtrl.patchValue(null);
        eastingCtrl.markAsDirty();
        eastingCtrl.updateValueAndValidity();
      }
      if (northingCtrl) {
        northingCtrl.patchValue(null);
        northingCtrl.markAsDirty();
        northingCtrl.updateValueAndValidity();
      }
      if (isEventTarget) {
        this.clearLocationControl();
      }
    } finally {
      this.isInternalMapUpdate = false;
    }

    this.renderAllFeatures(false);
    this.cdr.markForCheck();
  }

  // --- Form Listeners ---

  initFormListeners(): void {
    this.geometryControl = this.getGeometryControl() ?? undefined;
    this.centerpointControl = this.getCenterpointControl() ?? undefined;
    this.eastingControl = this.getEastingControl() ?? undefined;
    this.northingControl = this.getNorthingControl() ?? undefined;

    const locationForm = this.getLocationForm();
    if (locationForm?.controls['location_id']) {
      this.locationControl = locationForm.controls['location_id'];
    }

    if (this.locationControl) {
      this.locationControl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
        this.hasInitializedView = false;
        if (this.geometryControl) this.geometryControl.markAsPristine();
        if (this.eastingControl) this.eastingControl.markAsPristine();
        if (this.northingControl) this.northingControl.markAsPristine();
      });
    }

    if (this.mapTool?.placeBinding) {
      const placeCtrlName = this.mapTool.placeBinding.trim();
      let placeCtrl = locationForm?.controls[placeCtrlName];
      if (!placeCtrl && this.ctx?.formMap) {
        for (const form of this.ctx.formMap.values()) {
          if (form instanceof FormGroup && form.controls[placeCtrlName]) {
            placeCtrl = form.controls[placeCtrlName];
            break;
          }
        }
      }
      if (placeCtrl) {
        placeCtrl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe((val) => {
          if (val && typeof val === 'object' && val.geometry && this.mapView) {
            try {
              const parsed =
                typeof val.geometry === 'string' ? JSON.parse(val.geometry) : val.geometry;
              if (parsed && parsed.coordinates && parsed.type === 'Point') {
                const [lng, lat] = parsed.coordinates;
                const [x, y] = this.wgs84ToMapXY(lng, lat);
                this.executeGoTo({
                  center: new Point({
                    x,
                    y,
                    spatialReference: this.mapSpatialReference,
                  }),
                  zoom: Math.max(this.zoom, 13),
                });
              }
            } catch (e) {
              console.warn('Error parsing place geometry for map zoom:', e);
            }
          }
        });
      }
    }

    if (this.geometryControl) {
      this.geometryControl.statusChanges
        .pipe(
          takeUntil(this.destroy$),
          map(() => this.geometryControl?.dirty),
          distinctUntilChanged(),
        )
        .subscribe((isDirty) => {
          if (isDirty) {
            this.clearLocationControl();
          }
        });

      this.geometryControl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (this.isInternalMapUpdate) {
          return;
        }
        this.onGeometryControlChanged();
      });
    }

    if (this.centerpointControl) {
      this.centerpointControl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (this.isInternalMapUpdate) {
          return;
        }
        if (!this.syncCoordSystemWithData(true)) {
          this.renderAllFeatures(false);
        }
      });
    }

    if (this.eastingControl) {
      this.eastingControl.statusChanges
        .pipe(
          takeUntil(this.destroy$),
          map(() => this.eastingControl?.dirty),
          distinctUntilChanged(),
        )
        .subscribe((isDirty) => {
          if (isDirty) {
            this.clearLocationControl();
          }
        });

      this.eastingControl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (this.isInternalMapUpdate) {
          return;
        }
        this.onEastingNorthingControlChanged();
      });
    }

    if (this.northingControl) {
      this.northingControl.statusChanges
        .pipe(
          takeUntil(this.destroy$),
          map(() => this.northingControl?.dirty),
          distinctUntilChanged(),
        )
        .subscribe((isDirty) => {
          if (isDirty) {
            this.clearLocationControl();
          }
        });

      this.northingControl.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
        if (this.isInternalMapUpdate) {
          return;
        }
        this.onEastingNorthingControlChanged();
      });
    }

    this.bindOccurrencesListener(this.resolveOccurrencesArray());
    this.updateMapLocation(false);
  }

  private bindOccurrencesListener(occArray: UntypedFormArray | null): void {
    this.occSub?.unsubscribe();
    this.occurrencesArray = occArray ?? undefined;
    this.lastOccurrenceCount = occArray ? occArray.length : -1;
    this.occurrenceCount = occArray ? occArray.length : 0;

    if (occArray) {
      this.occSub = occArray.valueChanges.pipe(takeUntil(this.destroy$)).subscribe(() => {
        this.lastOccurrenceCount = occArray.length;
        this.occurrenceCount = occArray.length;
        if (this.isInternalMapUpdate) {
          return;
        }
        if (!this.syncCoordSystemWithData(true)) {
          this.renderAllFeatures(false);
        }
      });
    }
  }

  private onGeometryControlChanged(): void {
    const geoValue = this.getParsedGeometry();
    if (geoValue && geoValue.type && geoValue.coordinates) {
      if (geoValue.type === 'Point') {
        const [lng, lat] = geoValue.coordinates;
        if (this.mapService.isWithinNztmBounds(lat, lng)) {
          const nztm = this.mapService.toNZTM({ lat, lng });
          const easting = Math.round(nztm.easting);
          const northing = Math.round(nztm.northing);

          const eastingCtrl = this.getEastingControl();
          const northingCtrl = this.getNorthingControl();
          if (eastingCtrl && northingCtrl) {
            if (eastingCtrl.value !== easting || northingCtrl.value !== northing) {
              this.isInternalMapUpdate = true;
              try {
                eastingCtrl.patchValue(easting);
                northingCtrl.patchValue(northing);
                eastingCtrl.updateValueAndValidity();
                northingCtrl.updateValueAndValidity();
              } finally {
                this.isInternalMapUpdate = false;
              }
            }
          }
        }
      } else if (geoValue.type === 'LineString' || geoValue.type === 'Polygon') {
        const eastingCtrl = this.getEastingControl();
        const northingCtrl = this.getNorthingControl();
        if (eastingCtrl && northingCtrl) {
          if (eastingCtrl.value !== null || northingCtrl.value !== null) {
            this.isInternalMapUpdate = true;
            try {
              eastingCtrl.patchValue(null);
              northingCtrl.patchValue(null);
              eastingCtrl.updateValueAndValidity();
              northingCtrl.updateValueAndValidity();
            } finally {
              this.isInternalMapUpdate = false;
            }
          }
        }
      }
    }

    if (!this.syncCoordSystemWithData(true)) {
      this.updateMapLocation(false);
    }
  }

  private onEastingNorthingControlChanged(): void {
    const eastingCtrl = this.getEastingControl();
    const northingCtrl = this.getNorthingControl();
    if (!eastingCtrl || !northingCtrl) {
      return;
    }

    const easting = MapToolComponent.toNumber(eastingCtrl.value);
    const northing = MapToolComponent.toNumber(northingCtrl.value);

    if (easting > 0 && northing > 0) {
      const latLng = this.mapService.toLatLng({ easting, northing });
      const pointGeoJson = {
        type: 'Point',
        coordinates: [latLng.lng, latLng.lat],
      };

      const geomCtrl = this.getGeometryControl();
      if (geomCtrl) {
        this.isInternalMapUpdate = true;
        try {
          geomCtrl.patchValue(pointGeoJson);
          geomCtrl.updateValueAndValidity();
        } finally {
          this.isInternalMapUpdate = false;
        }
      }

      this.renderAllFeatures(false);
    } else if (!this.getGeometryControl()?.value) {
      this.renderAllFeatures(false);
    }
  }

  static toNumber(value: any): number {
    if (typeof value === 'number') {
      return Number.isFinite(value) ? value : 0;
    }
    if (typeof value === 'string') {
      const num = Number(value);
      return Number.isFinite(num) ? num : 0;
    }
    return 0;
  }

  getParsedGeometry(): any {
    const geomCtrl = this.getGeometryControl();
    if (!geomCtrl) {
      return null;
    }
    return parseGeoJsonGeometry(geomCtrl.value);
  }

  updateMapLocation(initialLoad = false, allowAutoZoom = true): void {
    if (!this.eventGraphicsLayer) {
      return;
    }

    const items = this.getItems();
    if (items && items.length > 0) {
      this.syncCoordSystemWithData(allowAutoZoom);
      this.renderMultipleGeometries(items, allowAutoZoom);
      return;
    }

    this.renderAllFeatures(initialLoad && allowAutoZoom);
  }

  // --- Multi-Feature Rendering & Labelling ---

  renderAllFeatures(zoomToExtent = false): void {
    if (!this.eventGraphicsLayer || !this.occurrenceGraphicsLayer) {
      return;
    }

    this.leaderGraphicsLayer?.removeAll();
    this.eventGraphicsLayer.removeAll();
    this.occurrenceGraphicsLayer.removeAll();
    this.leaderGraphics = [];
    this.occurrenceBadgeGraphics = [];
    this.occurrenceAnchors = [];
    this.eventAnchorPoint = null;
    this.hasCollapsedClusters = false;
    this.hasMarker = false;
    this.hasEventLayerData = false;

    const activeTarget = this.mapCoordinator?.activeTarget() ?? null;
    const editPhase = this.mapCoordinator?.editPhase() ?? 'idle';
    const hoveredTarget = this.mapCoordinator?.hoveredTarget() ?? null;
    const isEditing = editPhase !== 'idle' && !!activeTarget;

    if (isEditing && this.clusterPopover) {
      this.clusterPopover = null;
    }

    const allExtentGraphics: Graphic[] = [];
    const seenOccurrenceExtentCoords = new Set<string>();

    // 1. Render Parent Event / Location Layer (Teal underlay)
    const locForm = this.getLocationForm();
    const geomAttr = this.mapTool?.geometry?.trim() || 'geometry';
    const cpAttr = this.mapTool?.centerpoint?.trim() || 'centerpoint';

    let eventGeo = parseGeoJsonGeometry(locForm?.get(geomAttr)?.value ?? this.geometryControl?.value);
    let eventCp = parseGeoJsonGeometry(locForm?.get(cpAttr)?.value ?? this.centerpointControl?.value);

    // Fallback to legacy easting/northing if geometry is absent
    if (!eventGeo) {
      const eastingCtrl = this.getEastingControl();
      const northingCtrl = this.getNorthingControl();
      if (eastingCtrl && northingCtrl) {
        const easting = MapToolComponent.toNumber(eastingCtrl.value);
        const northing = MapToolComponent.toNumber(northingCtrl.value);
        if (easting > 0 && northing > 0) {
          const latLng = this.mapService.toLatLng({ easting, northing });
          eventGeo = { type: 'Point', coordinates: [latLng.lng, latLng.lat] };
        }
      }
    }

    const isEventActiveInSketch =
      isEditing &&
      activeTarget?.kind === 'event' &&
      editPhase !== 'awaiting-centerpoint' &&
      this.activeEditLayer &&
      this.activeEditLayer.graphics.length > 0;

    if (eventGeo) {
      this.hasMarker = true;
      this.hasEventLayerData = true;
      const esriEventGeom = this.geoJsonToEsriGeometry(eventGeo);
      if (esriEventGeom) {
        if (esriEventGeom.type === 'point') {
          this.eventAnchorPoint = esriEventGeom as Point;
        } else if (eventCp && eventCp.type === 'Point') {
          const cpPt = this.geoJsonToEsriGeometry(eventCp);
          if (cpPt && cpPt.type === 'point') {
            this.eventAnchorPoint = cpPt as Point;
          }
        }
        const isEventHighlighted =
          (activeTarget?.kind === 'event' && editPhase !== 'idle') ||
          hoveredTarget?.kind === 'event';

        if (!isEventActiveInSketch || this.activeEditKind === 'centerpoint') {
          this.addEventGraphics(esriEventGeom, eventCp, isEventHighlighted, allExtentGraphics);
        } else {
          // Track extent using the active edit graphic
          allExtentGraphics.push(new Graphic({ geometry: esriEventGeom }));
        }
      }
    } else if (eventCp && eventCp.type === 'Point') {
      const esriCp = this.geoJsonToEsriGeometry(eventCp);
      if (esriCp) {
        this.hasMarker = true;
        this.hasEventLayerData = true;
        this.eventAnchorPoint = esriCp as Point;
        this.addEventCenterpointPin(esriCp as Point, false, allExtentGraphics);
      }
    }

    // 2. Render Occurrences Layer (#1..#N)
    const occArray = this.resolveOccurrencesArray();
    this.occurrenceCount = occArray ? occArray.length : 0;

    if (occArray && occArray.length > 0) {
      for (let i = 0; i < occArray.length; i++) {
        const occForm = occArray.at(i);
        const occLocForm = this.resolveOccurrenceLocationForm(occForm);
        const occGeo = parseGeoJsonGeometry(occLocForm?.get('geometry')?.value);
        const occCp = parseGeoJsonGeometry(occLocForm?.get('centerpoint')?.value);

        const isOccActive =
          isEditing && activeTarget?.kind === 'occurrence' && activeTarget.index === i;
        const isOccHovered = hoveredTarget?.kind === 'occurrence' && hoveredTarget.index === i;
        const isOccInSketch =
          isOccActive &&
          editPhase !== 'awaiting-centerpoint' &&
          this.activeEditKind === 'geometry' &&
          this.activeEditLayer &&
          this.activeEditLayer.graphics.length > 0;

        const isPoly = occGeo?.type === 'Polygon' || occGeo?.type === 'MultiPolygon';
        const isMissingPolyCenter = isPoly && (!occCp || occCp.type !== 'Point');

        let strokeColor: any = '#f59e0b';
        let fillRgba: [number, number, number, number] = [245, 158, 11, 0.2];
        if (isOccActive || isOccHovered) {
          strokeColor = '#ff2dc0';
          fillRgba = [255, 45, 192, 0.28];
        } else if (isMissingPolyCenter) {
          strokeColor = '#dc2626';
          fillRgba = [220, 38, 38, 0.16];
        } else if (isEditing) {
          strokeColor = [245, 158, 11, 0.72];
          fillRgba = [245, 158, 11, 0.12];
        }

        const badgeColor =
          isOccActive || isOccHovered
            ? '#ff2dc0'
            : isMissingPolyCenter
              ? '#dc2626'
              : '#f59e0b';
        const labelText = isMissingPolyCenter ? `${i + 1}!` : `${i + 1}`;
        const attrs = { targetKind: 'occurrence', occurrenceIndex: i };

        let anchorPoint: Point | null = null;

        if (occGeo) {
          const esriGeom = this.geoJsonToEsriGeometry(occGeo);
          if (esriGeom) {
            this.hasMarker = true;

            if (esriGeom.type === 'point') {
              anchorPoint = esriGeom as Point;
              if (isOccInSketch) {
                allExtentGraphics.push(new Graphic({ geometry: esriGeom }));
              }
            } else if (esriGeom.type === 'multipoint') {
              const mp = esriGeom as Multipoint;
              if (!isOccInSketch) {
                const mpGraphic = new Graphic({
                  geometry: mp,
                  symbol: new SimpleMarkerSymbol({
                    style: 'circle',
                    color: strokeColor as any,
                    size: isOccActive || isOccHovered ? 10 : 8,
                    outline: { color: '#ffffff', width: 1.5 },
                  }),
                  attributes: attrs,
                });
                this.occurrenceGraphicsLayer.add(mpGraphic);
                allExtentGraphics.push(mpGraphic);
              } else {
                allExtentGraphics.push(new Graphic({ geometry: mp }));
              }

              if (occCp && occCp.type === 'Point') {
                anchorPoint = this.geoJsonToEsriGeometry(occCp) as Point;
              } else if (mp.points && mp.points.length > 0) {
                const sumX = mp.points.reduce((acc, p) => acc + p[0], 0);
                const sumY = mp.points.reduce((acc, p) => acc + p[1], 0);
                anchorPoint = new Point({
                  x: sumX / mp.points.length,
                  y: sumY / mp.points.length,
                  spatialReference: mp.spatialReference ?? this.mapSpatialReference,
                });
              }
            } else if (esriGeom.type === 'polyline') {
              if (!isOccInSketch) {
                // White halo casing under polyline for legibility on Topo & Satellite
                const halo = new Graphic({
                  geometry: esriGeom,
                  symbol: new SimpleLineSymbol({ color: '#ffffff', width: 5 }),
                  attributes: attrs,
                });
                const line = new Graphic({
                  geometry: esriGeom,
                  symbol: new SimpleLineSymbol({
                    color: strokeColor as any,
                    width: isOccActive || isOccHovered ? 3.5 : 3,
                  }),
                  attributes: attrs,
                });
                this.occurrenceGraphicsLayer.addMany([halo, line]);
                allExtentGraphics.push(line);
              } else {
                allExtentGraphics.push(new Graphic({ geometry: esriGeom }));
              }

              if (occCp && occCp.type === 'Point') {
                anchorPoint = this.geoJsonToEsriGeometry(occCp) as Point;
              } else {
                const coords =
                  occGeo.type === 'LineString' ? occGeo.coordinates : occGeo.coordinates?.[0];
                const mid = this.mapService.calculateLineMidpoint(coords);
                if (mid) {
                  anchorPoint = this.geoJsonToEsriGeometry(mid) as Point;
                }
              }
            } else if (esriGeom.type === 'polygon') {
              if (!isOccInSketch) {
                const polyGraphic = new Graphic({
                  geometry: esriGeom,
                  symbol: new SimpleFillSymbol({
                    color: fillRgba,
                    outline: {
                      color: strokeColor as any,
                      width: isOccActive || isOccHovered ? 3 : 2.5,
                      style: isMissingPolyCenter ? 'dash' : 'solid',
                    },
                  }),
                  attributes: attrs,
                });
                this.occurrenceGraphicsLayer.add(polyGraphic);
                allExtentGraphics.push(polyGraphic);
              } else {
                allExtentGraphics.push(new Graphic({ geometry: esriGeom }));
              }

              if (occCp && occCp.type === 'Point') {
                anchorPoint = this.geoJsonToEsriGeometry(occCp) as Point;
                // Bullseye pin beneath the #N badge unless currently dragging the centerpoint pin in Sketch
                if (anchorPoint && !(isOccActive && this.activeEditKind === 'centerpoint')) {
                  this.occurrenceGraphicsLayer.add(
                    new Graphic({
                      geometry: anchorPoint,
                      symbol: new SimpleMarkerSymbol({
                        style: 'cross',
                        color: badgeColor,
                        size: 10,
                        outline: { color: badgeColor, width: 2 },
                      }),
                      attributes: attrs,
                    }),
                  );
                }
              } else {
                anchorPoint = labelPointOperator.execute(esriGeom as any);
              }
            }
          }
        } else if (occCp && occCp.type === 'Point') {
          anchorPoint = this.geoJsonToEsriGeometry(occCp) as Point;
          this.hasMarker = true;
        }

        if (anchorPoint) {
          this.occurrenceAnchors.push({
            index: i,
            point: anchorPoint,
            badgeColor,
            labelText,
            isHighlighted: isOccActive || isOccHovered,
          });
          const coordKey = this.getCoordinateBucketKey(anchorPoint);
          if (!seenOccurrenceExtentCoords.has(coordKey)) {
            seenOccurrenceExtentCoords.add(coordKey);
            allExtentGraphics.push(new Graphic({ geometry: anchorPoint }));
          }
        }
      }

      this.updateOccurrenceBadges();
    }

    if ((zoomToExtent || !this.hasInitializedView) && allExtentGraphics.length > 0 && this.mapView) {
      this.hasInitializedView = true;
      this.zoomToGraphics(allExtentGraphics);
    }

    this.cdr.markForCheck();
  }

  private addEventGraphics(
    esriGeom: Point | Multipoint | Polyline | Polygon,
    eventCp: any,
    isHighlighted: boolean,
    extentCollector: Graphic[],
  ): void {
    if (!this.eventGraphicsLayer) {
      return;
    }
    const color = isHighlighted ? '#ff2dc0' : '#0d9488';
    const fillColor: [number, number, number, number] = isHighlighted
      ? [255, 45, 192, 0.22]
      : [13, 148, 136, 0.14];
    const attrs = { targetKind: 'event' };

    if (esriGeom.type === 'point') {
      this.addPrimaryDotGraphic(esriGeom as Point, isHighlighted, false, extentCollector);
    } else if (esriGeom.type === 'multipoint') {
      const mpGraphic = new Graphic({
        geometry: esriGeom,
        symbol: new SimpleMarkerSymbol({
          style: 'circle',
          color,
          size: isHighlighted ? 11 : 9,
          outline: { color: '#ffffff', width: 1.5 },
        }),
        attributes: attrs,
      });
      this.eventGraphicsLayer.add(mpGraphic);
      extentCollector.push(mpGraphic);

      if (eventCp && eventCp.type === 'Point') {
        const cpPt = this.geoJsonToEsriGeometry(eventCp) as Point;
        if (cpPt) {
          this.addEventCenterpointPin(cpPt, isHighlighted, extentCollector);
        }
      }
    } else if (esriGeom.type === 'polyline') {
      const halo = new Graphic({
        geometry: esriGeom,
        symbol: new SimpleLineSymbol({ color: '#ffffff', width: 5 }),
        attributes: attrs,
      });
      const line = new Graphic({
        geometry: esriGeom,
        symbol: new SimpleLineSymbol({
          color,
          width: isHighlighted ? 3.5 : 2.5,
          style: isHighlighted ? 'solid' : 'dash',
        }),
        attributes: attrs,
      });
      this.eventGraphicsLayer.addMany([halo, line]);
      extentCollector.push(line);

      if (eventCp && eventCp.type === 'Point') {
        const cpPt = this.geoJsonToEsriGeometry(eventCp) as Point;
        if (cpPt) {
          this.addEventCenterpointPin(cpPt, isHighlighted, extentCollector);
        }
      }
    } else if (esriGeom.type === 'polygon') {
      const poly = new Graphic({
        geometry: esriGeom,
        symbol: new SimpleFillSymbol({
          color: fillColor,
          outline: {
            color,
            width: isHighlighted ? 3 : 2.5,
            style: isHighlighted ? 'solid' : 'dash',
          },
        }),
        attributes: attrs,
      });
      this.eventGraphicsLayer.add(poly);
      extentCollector.push(poly);

      if (eventCp && eventCp.type === 'Point') {
        const cpPt = this.geoJsonToEsriGeometry(eventCp) as Point;
        if (cpPt) {
          this.addEventCenterpointPin(cpPt, isHighlighted, extentCollector);
        }
      }
    }
  }

  private addEventCenterpointPin(
    cpPt: Point,
    isHighlighted: boolean,
    extentCollector: Graphic[],
  ): void {
    this.addPrimaryDotGraphic(cpPt, isHighlighted, true, extentCollector);
  }

  private getPrimaryDotSymbol(): string {
    return (this.mapTool?.dotSymbol ?? '').trim();
  }

  private buildPrimaryDotPillSymbol(
    label: string,
    fillColor: string,
    isCenterpoint: boolean,
  ): PictureMarkerSymbol {
    const heightPx = isCenterpoint ? 18 : 22;
    const widthPx = Math.max(heightPx, Math.ceil(label.length * (isCenterpoint ? 7 : 7.8) + 12));
    const rx = (heightPx - 3) / 2;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">` +
      `<rect x="1.5" y="1.5" width="${widthPx - 3}" height="${heightPx - 3}" rx="${rx}" ry="${rx}" fill="${fillColor}" stroke="#ffffff" stroke-width="2"/>` +
      `</svg>`;
    return new PictureMarkerSymbol({
      url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      width: `${widthPx}px`,
      height: `${heightPx}px`,
    });
  }

  private addPrimaryDotGraphic(
    pt: Point,
    isHighlighted: boolean,
    isCenterpoint: boolean,
    extentCollector: Graphic[],
  ): void {
    if (!this.eventGraphicsLayer) {
      return;
    }
    const label = this.getPrimaryDotSymbol();
    const color = isHighlighted ? '#ff2dc0' : '#0d9488';
    const attrs = { targetKind: 'event' };
    const markerSymbol =
      label.length <= 1
        ? new SimpleMarkerSymbol({
            style: 'circle',
            color,
            size: isCenterpoint ? 16 : 20,
            outline: { color: '#ffffff', width: 2 },
          })
        : this.buildPrimaryDotPillSymbol(label, color, isCenterpoint);

    const markerGraphic = new Graphic({
      geometry: pt,
      symbol: markerSymbol,
      attributes: attrs,
    });

    if (label.length > 0) {
      const textGraphic = new Graphic({
        geometry: pt,
        symbol: new TextSymbol({
          text: label,
          color: '#ffffff',
          font: { family: 'sans-serif', size: isCenterpoint ? 9 : 10, weight: 'bold' },
          verticalAlignment: 'middle',
          horizontalAlignment: 'center',
        }),
        attributes: attrs,
      });
      this.eventGraphicsLayer.addMany([markerGraphic, textGraphic]);
    } else {
      this.eventGraphicsLayer.add(markerGraphic);
    }

    extentCollector.push(markerGraphic);
  }

  private getCoordinateBucketKey(pt: Point): string {
    const wkid = pt.spatialReference?.wkid ?? this.mapWkid;
    const isGeographic = !!pt.spatialReference?.isGeographic || wkid === 4326;
    const xKey = isGeographic ? pt.x.toFixed(6) : pt.x.toFixed(3);
    const yKey = isGeographic ? pt.y.toFixed(6) : pt.y.toFixed(3);
    return `${wkid}:${xKey}:${yKey}`;
  }

  private getClusterPillDimensions(label: string): { widthPx: number; heightPx: number } {
    return {
      widthPx: Math.max(40, Math.ceil(label.length * 8.5 + 18)),
      heightPx: 28,
    };
  }

  private buildClusterPillSymbol(label: string, isActive: boolean): PictureMarkerSymbol {
    const fillColor = isActive ? CLUSTER_PILL_ACTIVE_COLOR : CLUSTER_PILL_COLOR;
    const { widthPx, heightPx } = this.getClusterPillDimensions(label);
    const rx = (heightPx - 3) / 2;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${widthPx}" height="${heightPx}" viewBox="0 0 ${widthPx} ${heightPx}">` +
      `<rect x="1.5" y="1.5" width="${widthPx - 3}" height="${heightPx - 3}" rx="${rx}" ry="${rx}" fill="${fillColor}" stroke="#ffffff" stroke-width="2"/>` +
      `</svg>`;
    return new PictureMarkerSymbol({
      url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`,
      width: `${widthPx}px`,
      height: `${heightPx}px`,
    });
  }

  private addClusterLeaderLine(
    fromPt: Point,
    toPt: Point,
    attributes: Record<string, any>,
  ): void {
    const targetLayer = this.leaderGraphicsLayer ?? this.occurrenceGraphicsLayer;
    if (!targetLayer) {
      return;
    }
    const leader = new Graphic({
      geometry: new Polyline({
        paths: [
          [
            [fromPt.x, fromPt.y],
            [toPt.x, toPt.y],
          ],
        ],
        spatialReference: fromPt.spatialReference ?? this.mapSpatialReference,
      }),
      symbol: new SimpleLineSymbol({
        color: '#334155',
        width: 2,
        style: 'short-dot',
      }),
      attributes,
    });
    this.leaderGraphics.push(leader);
    targetLayer.add(leader);
  }

  private addCollapsedClusterPill(
    clusterKey: string,
    cluster: OccurrenceAnchor[],
    pillPt: Point,
  ): void {
    if (!this.occurrenceGraphicsLayer) {
      return;
    }
    const clusterIndices = cluster.map((a) => a.index);
    const isActive = this.clusterPopover?.clusterKey === clusterKey;
    const label = `x${cluster.length}`;
    const attributes = {
      targetKind: 'occurrenceCluster',
      clusterKey,
      clusterIndices,
    };
    const pillGraphic = new Graphic({
      geometry: pillPt,
      symbol: this.buildClusterPillSymbol(label, isActive),
      attributes,
    });
    const textGraphic = new Graphic({
      geometry: pillPt,
      symbol: new TextSymbol({
        text: label,
        color: '#ffffff',
        font: {
          family: 'sans-serif',
          size: 10,
          weight: 'bold',
        },
        verticalAlignment: 'middle',
        horizontalAlignment: 'center',
      }),
      attributes,
    });
    this.occurrenceBadgeGraphics.push(pillGraphic, textGraphic);
    this.occurrenceGraphicsLayer.addMany([pillGraphic, textGraphic]);
  }

  private renderFallbackBucket(bucketKey: string, anchors: OccurrenceAnchor[]): void {
    if (anchors.length > OCCURRENCE_SPIDERFY_LIMIT) {
      this.hasCollapsedClusters = true;
      this.addCollapsedClusterPill(bucketKey, anchors, anchors[0].point);
      const highlighted = anchors.filter(
        (a) => a.isHighlighted || a.index === this.highlightedIndex,
      );
      for (const h of highlighted) {
        this.addBadgeAtPoint(
          {
            ...h,
            isHighlighted: true,
            badgeColor: CLUSTER_PILL_ACTIVE_COLOR,
          },
          h.point,
        );
      }
      return;
    }

    for (const anchor of anchors) {
      this.addBadgeAtPoint(anchor, anchor.point);
    }
  }

  /**
   * Renders Occurrence #1..#N circle badges and deconflicts closely clustered markers.
   * Screen-space clusters with <= OCCURRENCE_SPIDERFY_LIMIT (10) items fan out radially;
   * clusters with > 10 items collapse into an indigo xN rounded pill with active/hovered pop-out.
   */
  private updateOccurrenceBadges(): void {
    if (!this.occurrenceGraphicsLayer) {
      return;
    }

    if (this.leaderGraphics.length > 0) {
      (this.leaderGraphicsLayer ?? this.occurrenceGraphicsLayer).removeMany(this.leaderGraphics);
      this.leaderGraphics = [];
    }

    if (this.occurrenceBadgeGraphics.length > 0) {
      this.occurrenceGraphicsLayer.removeMany(this.occurrenceBadgeGraphics);
      this.occurrenceBadgeGraphics = [];
    }

    this.hasCollapsedClusters = false;

    if (this.occurrenceAnchors.length === 0) {
      return;
    }

    interface CoordBucket {
      key: string;
      anchors: OccurrenceAnchor[];
      repPoint: Point;
    }

    // Group exact-coordinate anchors BEFORE calling toScreen() so 500 coincident points require 1 projection.
    const coordBucketMap = new Map<string, CoordBucket>();
    for (const anchor of this.occurrenceAnchors) {
      const key = this.getCoordinateBucketKey(anchor.point);
      let bucket = coordBucketMap.get(key);
      if (!bucket) {
        bucket = { key, anchors: [], repPoint: anchor.point };
        coordBucketMap.set(key, bucket);
      }
      bucket.anchors.push(anchor);
    }
    const coordBuckets = Array.from(coordBucketMap.values());

    const canProjectToScreen = !!(
      this.mapView &&
      this.mapView.ready &&
      this.mapView.extent &&
      typeof this.mapView.toScreen === 'function' &&
      typeof this.mapView.toMap === 'function'
    );

    if (!canProjectToScreen) {
      for (const bucket of coordBuckets) {
        this.renderFallbackBucket(bucket.key, bucket.anchors);
      }
      return;
    }

    interface ProjectedBucket extends CoordBucket {
      sx: number;
      sy: number;
    }

    const projected: ProjectedBucket[] = [];

    for (const bucket of coordBuckets) {
      try {
        const screenPt = this.mapView!.toScreen(bucket.repPoint);
        if (screenPt && Number.isFinite(screenPt.x) && Number.isFinite(screenPt.y)) {
          projected.push({ ...bucket, sx: screenPt.x, sy: screenPt.y });
        } else {
          this.renderFallbackBucket(bucket.key, bucket.anchors);
        }
      } catch {
        this.renderFallbackBucket(bucket.key, bucket.anchors);
      }
    }

    let eventScreenPt: { x: number; y: number } | null = null;
    if (this.eventAnchorPoint) {
      try {
        const pt = this.mapView!.toScreen(this.eventAnchorPoint);
        if (pt && Number.isFinite(pt.x) && Number.isFinite(pt.y)) {
          eventScreenPt = { x: pt.x, y: pt.y };
        }
      } catch {
        eventScreenPt = null;
      }
    }

    const visited = new Array(projected.length).fill(false);
    const thresholdSq = 18 * 18;

    for (let i = 0; i < projected.length; i++) {
      if (visited[i]) continue;
      visited[i] = true;
      const groupBuckets: ProjectedBucket[] = [projected[i]];

      for (let j = i + 1; j < projected.length; j++) {
        if (visited[j]) continue;
        const dx = projected[j].sx - projected[i].sx;
        const dy = projected[j].sy - projected[i].sy;
        if (dx * dx + dy * dy <= thresholdSq) {
          visited[j] = true;
          groupBuckets.push(projected[j]);
        }
      }

      const cluster: OccurrenceAnchor[] = [];
      for (const b of groupBuckets) {
        cluster.push(...b.anchors);
      }

      if (cluster.length === 1) {
        this.addBadgeAtPoint(cluster[0], cluster[0].point);
        continue;
      }

      let weightedX = 0;
      let weightedY = 0;
      for (const b of groupBuckets) {
        weightedX += b.sx * b.anchors.length;
        weightedY += b.sy * b.anchors.length;
      }
      const cx = weightedX / cluster.length;
      const cy = weightedY / cluster.length;

      if (cluster.length <= OCCURRENCE_SPIDERFY_LIMIT) {
        const radiusPx = Math.max(40, cluster.length * 6);

        for (let k = 0; k < cluster.length; k++) {
          const item = cluster[k];
          const angle = (2 * Math.PI * k) / cluster.length - Math.PI / 2;
          const fx = cx + radiusPx * Math.cos(angle);
          const fy = cy + radiusPx * Math.sin(angle);
          const fannedMapPt = this.mapView!.toMap({ x: fx, y: fy });

          if (fannedMapPt) {
            this.addClusterLeaderLine(item.point, fannedMapPt, {
              targetKind: 'occurrence',
              occurrenceIndex: item.index,
            });
            this.addBadgeAtPoint(item, fannedMapPt);
          } else {
            this.addBadgeAtPoint(item, item.point);
          }
        }
        continue;
      }

      // Collapsed rounded pill mode (> OCCURRENCE_SPIDERFY_LIMIT)
      this.hasCollapsedClusters = true;
      const clusterKey =
        groupBuckets.length === 1
          ? groupBuckets[0].key
          : groupBuckets
              .map((b) => b.key)
              .sort()
              .join('|');

      const tooCloseToEvent =
        !!eventScreenPt && Math.hypot(cx - eventScreenPt.x, cy - eventScreenPt.y) < 22;

      let pillScreenX = cx;
      let pillScreenY = cy;
      let pillPoint = groupBuckets[0].repPoint;
      let wasOffsetFromEvent = false;

      if (tooCloseToEvent) {
        const { widthPx } = this.getClusterPillDimensions(`x${cluster.length}`);
        pillScreenX = cx + 28 + Math.round(widthPx / 4);
        pillScreenY = cy - 28;
        const offsetMapPt = this.mapView!.toMap({ x: pillScreenX, y: pillScreenY });
        if (offsetMapPt) {
          pillPoint = offsetMapPt;
          wasOffsetFromEvent = true;
          this.addClusterLeaderLine(groupBuckets[0].repPoint, pillPoint, {
            targetKind: 'occurrenceCluster',
            clusterKey,
            clusterIndices: cluster.map((a) => a.index),
          });
        } else {
          pillScreenX = cx;
          pillScreenY = cy;
        }
      } else if (groupBuckets.length > 1) {
        const centerMapPt = this.mapView!.toMap({ x: cx, y: cy });
        if (centerMapPt) {
          pillPoint = centerMapPt;
        }
      }

      this.addCollapsedClusterPill(clusterKey, cluster, pillPoint);

      // Keep active or hovered item(s) popped out on top in magenta so selection stays visible
      const highlighted = cluster.filter(
        (a) => a.isHighlighted || a.index === this.highlightedIndex,
      );
      for (let hi = 0; hi < highlighted.length; hi++) {
        const h = highlighted[hi];
        const baseAngle = wasOffsetFromEvent ? (5 * Math.PI) / 4 : -Math.PI / 4;
        const angle = baseAngle + hi * (Math.PI / 4);
        const offsetDist = wasOffsetFromEvent ? 54 : 60;
        const originX = wasOffsetFromEvent ? cx : pillScreenX;
        const originY = wasOffsetFromEvent ? cy : pillScreenY;
        const popSx = originX + offsetDist * Math.cos(angle);
        const popSy = originY + offsetDist * Math.sin(angle);
        const popPt = this.mapView!.toMap({ x: popSx, y: popSy }) ?? h.point;

        if (popPt !== h.point) {
          this.addClusterLeaderLine(h.point, popPt, {
            targetKind: 'occurrence',
            occurrenceIndex: h.index,
          });
        }

        this.addBadgeAtPoint(
          {
            ...h,
            isHighlighted: true,
            badgeColor: CLUSTER_PILL_ACTIVE_COLOR,
          },
          popPt,
        );
      }
    }
  }

  private addBadgeAtPoint(anchor: OccurrenceAnchor, pt: Point): void {
    if (!this.occurrenceGraphicsLayer) {
      return;
    }
    const attrs = {
      targetKind: 'occurrence',
      occurrenceIndex: anchor.index,
    };

    const circle = new Graphic({
      geometry: pt,
      symbol: new SimpleMarkerSymbol({
        style: 'circle',
        color: anchor.badgeColor,
        size: anchor.isHighlighted ? 26 : 22,
        outline: {
          color: '#ffffff',
          width: anchor.isHighlighted ? 2.5 : 2,
        },
      }),
      attributes: attrs,
    });

    const text = new Graphic({
      geometry: pt,
      symbol: new TextSymbol({
        text: anchor.labelText,
        color: '#ffffff',
        font: {
          family: 'sans-serif',
          size: !anchor.isHighlighted && anchor.labelText.length > 2 ? 9 : 10,
          weight: 'bold',
        },
        verticalAlignment: 'middle',
        horizontalAlignment: 'center',
      }),
      attributes: attrs,
    });

    this.occurrenceBadgeGraphics.push(circle, text);
    this.occurrenceGraphicsLayer.addMany([circle, text]);
  }

  private zoomToGraphics(graphics: Graphic[]): void {
    if (!this.mapView || graphics.length === 0) {
      return;
    }
    if (graphics.length === 1) {
      const geom = graphics[0].geometry;
      if (geom?.type === 'point') {
        this.executeGoTo(
          { center: geom as Point, zoom: Math.max(this.zoom, 12) },
          { animate: false },
        );
        return;
      }
      if (geom && (geom as any).extent) {
        this.executeGoTo((geom as any).extent.expand(1.3), { animate: false });
        return;
      }
    }
    this.executeGoTo(graphics, { animate: false });
  }

  panMapToTarget(target: MapEditTarget, force = false, allowDefer = true): void {
    if (!this.mapView) {
      return;
    }
    if (allowDefer && this.mapView.ready === false) {
      this.pendingPanRequest = { target, force };
      return;
    }
    const geo =
      parseGeoJsonGeometry(target.formGroup?.get(target.geometryAttr)?.value) ||
      parseGeoJsonGeometry(target.formGroup?.get(target.centerpointAttr)?.value);
    if (!geo) {
      return;
    }
    const esriGeom = this.geoJsonToEsriGeometry(geo);
    if (!esriGeom) {
      return;
    }

    // Only pan/zoom if geometry lies outside current viewport unless forced (e.g. file import)
    if (!force && this.mapView.extent) {
      try {
        if (esriGeom.type === 'point' && this.mapView.extent.contains(esriGeom as Point)) {
          return;
        }
        if (esriGeom.extent && this.mapView.extent.contains(esriGeom.extent)) {
          return;
        }
      } catch {
        // proceed with goTo
      }
    }

    this.hasInitializedView = true;

    if (esriGeom.type === 'point') {
      this.executeGoTo({
        center: esriGeom as Point,
        zoom: Math.max(this.mapView.zoom || this.zoom, 13),
      });
    } else if (esriGeom.extent) {
      if (esriGeom.extent.width === 0 && esriGeom.extent.height === 0) {
        this.executeGoTo({
          center: esriGeom.extent.center,
          zoom: Math.max(this.mapView.zoom || this.zoom, 13),
        });
      } else {
        this.executeGoTo(esriGeom.extent.expand(1.3));
      }
    }
  }

  geoJsonToEsriGeometry(geo: any): Point | Multipoint | Polyline | Polygon | null {
    const parsed = parseGeoJsonGeometry(geo);
    if (!parsed || !parsed.type || !parsed.coordinates) {
      return null;
    }

    if (parsed.type === 'Point') {
      const [lng, lat] = parsed.coordinates;
      const [x, y] = this.wgs84ToMapXY(lng, lat);
      return new Point({ x, y, spatialReference: this.mapSpatialReference });
    }

    if (parsed.type === 'MultiPoint') {
      const points = Array.isArray(parsed.coordinates)
        ? parsed.coordinates.map((c: [number, number]) => this.wgs84ToMapXY(c[0], c[1]))
        : [];
      return new Multipoint({ points, spatialReference: this.mapSpatialReference });
    }

    if (parsed.type === 'LineString') {
      const paths = [
        parsed.coordinates.map((c: [number, number]) => this.wgs84ToMapXY(c[0], c[1])),
      ];
      return new Polyline({ paths, spatialReference: this.mapSpatialReference });
    }

    if (parsed.type === 'MultiLineString') {
      const paths = parsed.coordinates.map((line: [number, number][]) =>
        line.map((c) => this.wgs84ToMapXY(c[0], c[1])),
      );
      return new Polyline({ paths, spatialReference: this.mapSpatialReference });
    }

    if (parsed.type === 'Polygon') {
      const rings = parsed.coordinates.map((ring: [number, number][]) =>
        ring.map((c) => this.wgs84ToMapXY(c[0], c[1])),
      );
      return new Polygon({ rings, spatialReference: this.mapSpatialReference });
    }

    if (parsed.type === 'MultiPolygon') {
      const rings: number[][][] = [];
      for (const poly of parsed.coordinates) {
        if (Array.isArray(poly)) {
          for (const ring of poly) {
            rings.push(ring.map((c: [number, number]) => this.wgs84ToMapXY(c[0], c[1])));
          }
        }
      }
      return new Polygon({ rings, spatialReference: this.mapSpatialReference });
    }

    return null;
  }

  // --- Legacy & Click Handlers ---

  clearCoordinates(): void {
    const geomCtrl = this.getGeometryControl();
    const cpCtrl = this.getCenterpointControl();
    const eastingCtrl = this.getEastingControl();
    const northingCtrl = this.getNorthingControl();

    this.isInternalMapUpdate = true;
    try {
      if (geomCtrl) {
        geomCtrl.patchValue(null);
        geomCtrl.markAsDirty();
        geomCtrl.updateValueAndValidity();
      }
      if (cpCtrl) {
        cpCtrl.patchValue(null);
        cpCtrl.markAsDirty();
        cpCtrl.updateValueAndValidity();
      }
      if (eastingCtrl) {
        eastingCtrl.patchValue(null);
        eastingCtrl.markAsDirty();
        eastingCtrl.updateValueAndValidity();
      }
      if (northingCtrl) {
        northingCtrl.patchValue(null);
        northingCtrl.markAsDirty();
        northingCtrl.updateValueAndValidity();
      }
      this.clearLocationControl();
    } finally {
      this.isInternalMapUpdate = false;
    }
    this.renderAllFeatures(false);
    this.cdr.markForCheck();
  }

  doEditorAction(): void {
    this.propertySheetService.edit('Map', this.mapTool);
  }

  clearLocationControl(): void {
    if (this.locationControl) {
      this.locationControl.patchValue(null);
    }
  }

  onMapClick(event: any): void {
    const editMode = this.ctx && this.ctx.mode === 'edit';
    const currentPhase = this.mapCoordinator?.editPhase() ?? 'idle';

    // Step 2 of Two-Step Polygon Flow: map-canvas click places centerpoint without blocking UI outside the map
    if (editMode && currentPhase === 'awaiting-centerpoint' && event?.mapPoint) {
      const target = this.mapCoordinator?.activeTarget();
      if (target) {
        const wgs = this.mapXYToWgs84(event.mapPoint.x, event.mapPoint.y);
        const pointGeoJson: GeoJsonPoint = {
          type: 'Point',
          coordinates: [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))],
        };
        this.commitCenterpointAndEnterPinAdjust(
          target,
          pointGeoJson,
          event.mapPoint as Point,
        );
        return;
      }
    }

    const shiftKeyPressed = !!event?.native?.shiftKey;

    // Shift+Click quick shortcut for dropping a point at the current cursor location without resetting zoom
    if (editMode && shiftKeyPressed && event.mapPoint) {
      const target = this.ensureActiveTarget();
      const formGroup = target?.formGroup || this.getLocationForm();
      const geomAttr = target?.geometryAttr || this.mapTool?.geometry?.trim() || 'geometry';
      const cpAttr = target?.centerpointAttr || this.mapTool?.centerpoint?.trim() || 'centerpoint';

      const geomCtrl = formGroup?.get(geomAttr) || this.getGeometryControl();
      const cpCtrl = formGroup?.get(cpAttr) || this.getCenterpointControl();
      const isEventTarget = !target || target.kind === 'event';
      const eastingCtrl = isEventTarget ? this.getEastingControl() : null;
      const northingCtrl = isEventTarget ? this.getNorthingControl() : null;

      const wgs = this.mapXYToWgs84(event.mapPoint.x, event.mapPoint.y);
      const pointGeoJson: GeoJsonPoint = {
        type: 'Point',
        coordinates: [Number(wgs.lng.toFixed(7)), Number(wgs.lat.toFixed(7))],
      };

      this.isInternalMapUpdate = true;
      try {
        if (geomCtrl) {
          geomCtrl.patchValue(pointGeoJson);
          geomCtrl.markAsDirty();
          geomCtrl.updateValueAndValidity();
        }
        if (cpCtrl) {
          cpCtrl.patchValue({
            type: 'Point',
            coordinates: [...pointGeoJson.coordinates] as [number, number],
          });
          cpCtrl.markAsDirty();
          cpCtrl.updateValueAndValidity();
        }
        if (eastingCtrl && northingCtrl && this.mapService.isWithinNztmBounds(wgs.lat, wgs.lng)) {
          const nztm = this.mapService.toNZTM(wgs);
          eastingCtrl.patchValue(Math.round(nztm.easting));
          northingCtrl.patchValue(Math.round(nztm.northing));
          eastingCtrl.markAsDirty();
          northingCtrl.markAsDirty();
          eastingCtrl.updateValueAndValidity();
          northingCtrl.updateValueAndValidity();
        }
        if (isEventTarget) {
          this.clearLocationControl();
        }
      } finally {
        this.isInternalMapUpdate = false;
        this.cdr.markForCheck();
      }

      this.renderAllFeatures(false);
      return;
    }

    // Bidirectional focus: clicking an Occurrence graphic/#N badge or Event graphic highlights and scrolls to its form section;
    // clicking a collapsed xN cluster pill opens the cluster summary popover without triggering page scroll.
    const focusLayers = [
      this.occurrenceGraphicsLayer,
      this.eventGraphicsLayer,
    ].filter((l): l is GraphicsLayer => !!l);
    if (this.mapView && focusLayers.length > 0 && currentPhase === 'idle') {
      this.mapView
        .hitTest(event, { include: focusLayers })
        .then((hitResp: any) => {
          this.ngZone.run(() => {
            const occHit = hitResp?.results?.find(
              (r: any) =>
                r.type === 'graphic' &&
                r.graphic?.attributes?.targetKind === 'occurrence' &&
                typeof r.graphic.attributes.occurrenceIndex === 'number',
            );
            if (occHit) {
              this.highlightedIndex = occHit.graphic.attributes.occurrenceIndex;
              this.mapCoordinator?.focusCard(occHit.graphic.attributes.occurrenceIndex);
              this.updateOccurrenceBadges();
              this.cdr.markForCheck();
              return;
            }
            const clusterHit = hitResp?.results?.find(
              (r: any) =>
                r.type === 'graphic' &&
                r.graphic?.attributes?.targetKind === 'occurrenceCluster' &&
                Array.isArray(r.graphic.attributes.clusterIndices),
            );
            if (clusterHit) {
              const attrs = clusterHit.graphic.attributes;
              this.openClusterPopover(
                String(attrs.clusterKey || 'cluster'),
                attrs.clusterIndices,
              );
              return;
            }
            if (this.clusterPopover) {
              this.closeClusterPopover();
            }
            const eventHit = hitResp?.results?.find(
              (r: any) =>
                r.type === 'graphic' &&
                r.graphic?.attributes?.targetKind === 'event',
            );
            if (eventHit) {
              this.mapCoordinator?.focusEvent();
              return;
            }
            this.hitTestReferenceLayers(event);
          });
        })
        .catch(() => {
          this.hitTestReferenceLayers(event);
        });
      return;
    }

    if (this.clusterPopover) {
      this.closeClusterPopover();
    }
    this.hitTestReferenceLayers(event);
  }

  // --- Cluster Popover State & Lookup ---

  openClusterPopover(clusterKey: string, indices: number[]): void {
    this.clusterLookupSub?.unsubscribe();
    this.clusterLookupSub = undefined;

    if (this.clusterPopover?.clusterKey === clusterKey) {
      this.closeClusterPopover();
      return;
    }

    const occArray = this.resolveOccurrencesArray();
    const sortedIndices = [...indices].sort((a, b) => a - b);

    let ownerMetaEntity: MetaEntity | null = null;
    let labelMetaAttribute: MetaAttribute | null = null;
    let targetName = 'Taxon';
    const missingIds: string[] = [];

    const items: ClusterPopoverItem[] = sortedIndices.map((idx) => {
      const occForm = occArray?.at(idx) as UntypedFormGroup | undefined;
      const resolved = this.extractClusterItemSummary(occForm, idx);
      if (resolved.ownerMetaEntity && !ownerMetaEntity) {
        ownerMetaEntity = resolved.ownerMetaEntity;
      }
      if (resolved.metaAttribute && !labelMetaAttribute) {
        labelMetaAttribute = resolved.metaAttribute;
        targetName = resolved.targetName;
      }
      if (resolved.needsLookup && resolved.taxonId) {
        missingIds.push(resolved.taxonId);
      }
      return resolved.item;
    });

    const speciesGroups = this.buildClusterSpeciesGroups(items);
    const canResolveAsync =
      missingIds.length > 0 &&
      !!this.typeaheadService &&
      !!ownerMetaEntity &&
      !!labelMetaAttribute;

    const finalItems = canResolveAsync
      ? items
      : items.map((row) =>
          row.taxonName === 'Loading...'
            ? {
                ...row,
                taxonName: row.taxonId ? `ID: ${row.taxonId.slice(0, 8)}` : 'Unidentified taxon',
                label: row.recordNumber || `Occurrence #${row.displayIndex}`,
              }
            : row,
        );

    this.clusterPopover = {
      clusterKey,
      totalCount: finalItems.length,
      indices: sortedIndices,
      items: finalItems,
      speciesGroups: canResolveAsync
        ? speciesGroups
        : this.buildClusterSpeciesGroups(finalItems),
      activeTab: 'species',
      selectedTaxonFilter: null,
      filterText: '',
      visibleLimit: 100,
      isLoadingTaxa: canResolveAsync,
    };

    this.updateOccurrenceBadges();
    this.cdr.markForCheck();

    if (canResolveAsync && ownerMetaEntity && labelMetaAttribute) {
      this.batchResolveTaxonNames(
        clusterKey,
        targetName,
        ownerMetaEntity,
        labelMetaAttribute,
        missingIds,
      );
    }
  }

  closeClusterPopover(): void {
    this.clusterLookupSub?.unsubscribe();
    this.clusterLookupSub = undefined;
    if (!this.clusterPopover) {
      return;
    }
    this.clusterPopover = null;
    if (this.highlightedIndex !== null) {
      this.highlightedIndex = null;
      this.mapCoordinator?.setHoveredTarget(null);
    }
    this.updateOccurrenceBadges();
    this.cdr.markForCheck();
  }

  setClusterPopoverTab(tab: 'species' | 'items'): void {
    if (!this.clusterPopover) {
      return;
    }
    this.clusterPopover = {
      ...this.clusterPopover,
      activeTab: tab,
    };
    this.cdr.markForCheck();
  }

  setClusterPopoverFilter(text: string): void {
    if (!this.clusterPopover) {
      return;
    }
    this.clusterPopover = {
      ...this.clusterPopover,
      filterText: text,
      visibleLimit: 100,
    };
    this.cdr.markForCheck();
  }

  clearClusterTaxonFilter(): void {
    if (!this.clusterPopover) {
      return;
    }
    this.clusterPopover = {
      ...this.clusterPopover,
      selectedTaxonFilter: null,
      visibleLimit: 100,
    };
    this.cdr.markForCheck();
  }

  onClusterPopoverSelectSpecies(group: ClusterSpeciesGroup): void {
    if (!this.clusterPopover) {
      return;
    }
    this.clusterPopover = {
      ...this.clusterPopover,
      activeTab: 'items',
      selectedTaxonFilter: group.taxonName,
      visibleLimit: 100,
    };
    this.cdr.markForCheck();
  }

  onClusterPopoverHoverItem(index: number | null): void {
    if (this.highlightedIndex === index) {
      return;
    }
    this.highlightedIndex = index;
    this.mapCoordinator?.setHoveredTarget(
      index !== null ? { kind: 'occurrence', index } : null,
    );
    this.updateOccurrenceBadges();
    this.cdr.markForCheck();
  }

  onClusterPopoverSelectItem(item: ClusterPopoverItem): void {
    this.highlightedIndex = item.index;
    this.mapCoordinator?.setHoveredTarget({ kind: 'occurrence', index: item.index });
    this.mapCoordinator?.focusCard(item.index);
    this.updateOccurrenceBadges();
    this.cdr.markForCheck();
  }

  showMoreClusterItems(): void {
    if (!this.clusterPopover) {
      return;
    }
    this.clusterPopover = {
      ...this.clusterPopover,
      visibleLimit: this.clusterPopover.visibleLimit + 100,
    };
    this.cdr.markForCheck();
  }

  getFilteredClusterItems(): ClusterPopoverItem[] {
    if (!this.clusterPopover) {
      return [];
    }
    let list = this.clusterPopover.items;
    if (this.clusterPopover.selectedTaxonFilter) {
      const targetTaxon = this.clusterPopover.selectedTaxonFilter;
      list = list.filter((item) => item.taxonName === targetTaxon);
    }
    const q = this.clusterPopover.filterText.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (item) =>
          `#${item.displayIndex}`.includes(q) ||
          item.taxonName.toLowerCase().includes(q) ||
          item.recordNumber.toLowerCase().includes(q) ||
          item.dateLabel.toLowerCase().includes(q) ||
          item.statusLabel.toLowerCase().includes(q),
      );
    }
    return list;
  }

  getVisibleClusterItems(): ClusterPopoverItem[] {
    if (!this.clusterPopover) {
      return [];
    }
    return this.getFilteredClusterItems().slice(0, this.clusterPopover.visibleLimit);
  }

  private extractClusterItemSummary(
    occForm: UntypedFormGroup | undefined,
    idx: number,
  ): {
    item: ClusterPopoverItem;
    taxonId: string | null;
    needsLookup: boolean;
    targetName: string;
    ownerMetaEntity: MetaEntity | null;
    metaAttribute: MetaAttribute | null;
  } {
    const displayIndex = idx + 1;
    const rawVal = occForm?.value || {};
    const recordNumber = String(
      occForm?.get('record_number')?.value ??
        occForm?.get('field_number')?.value ??
        occForm?.get('organism_id')?.value ??
        rawVal?.record_number ??
        '',
    ).trim();
    const rawDate =
      occForm?.get('occurrence_date')?.value ??
      occForm?.get('event_begin_date')?.value ??
      occForm?.get('date')?.value ??
      rawVal?.occurrence_date;
    const dateLabel = rawDate ? this.formatDate(rawDate) : '';
    const statusLabel = String(
      occForm?.get('occurrence_status')?.value ??
        occForm?.get('status')?.value ??
        rawVal?.occurrence_status ??
        '',
    ).trim();

    const { control, attribute, targetName } = this.resolveManyToOneLabelControl(occForm);
    const ownerMetaEntity = this.resolveOccurrenceOwnerMetaEntity(occForm, attribute);

    let taxonId: string | null = null;
    let taxonName = '';
    let needsLookup = false;

    const nestedObj =
      (occForm?.get('taxon')?.value && typeof occForm.get('taxon')?.value === 'object'
        ? occForm.get('taxon')?.value
        : null) ||
      (occForm?.get('species')?.value && typeof occForm.get('species')?.value === 'object'
        ? occForm.get('species')?.value
        : null) ||
      (control?.value && typeof control.value === 'object' ? control.value : null);

    if (nestedObj) {
      taxonId = nestedObj.id ? String(nestedObj.id) : null;
      taxonName = String(
        nestedObj.canonical_name ||
          nestedObj.common_name ||
          nestedObj.displayText ||
          nestedObj.name ||
          nestedObj.label ||
          '',
      ).trim();
    }

    if (!taxonId && typeof control?.value === 'string' && control.value.trim()) {
      taxonId = control.value.trim();
    } else if (!taxonId && typeof rawVal?.taxon_id === 'string' && rawVal.taxon_id.trim()) {
      taxonId = rawVal.taxon_id.trim();
    } else if (!taxonId && typeof rawVal?.species_id === 'string' && rawVal.species_id.trim()) {
      taxonId = rawVal.species_id.trim();
    }

    if (!taxonName && taxonId) {
      const cached = this.typeaheadLabelCache.get(`${targetName}:${taxonId}`);
      if (cached) {
        taxonName = cached;
      } else {
        taxonName = 'Loading...';
        needsLookup = true;
      }
    }

    if (!taxonName) {
      taxonName = 'Unidentified taxon';
    }

    return {
      item: {
        index: idx,
        displayIndex,
        label: taxonName,
        taxonId,
        taxonName,
        recordNumber,
        dateLabel,
        statusLabel,
      },
      taxonId,
      needsLookup,
      targetName,
      ownerMetaEntity,
      metaAttribute: attribute,
    };
  }

  private resolveManyToOneLabelControl(occForm: UntypedFormGroup | undefined): {
    control: AbstractControl | null;
    attribute: MetaAttribute | null;
    targetName: string;
  } {
    if (!occForm?.controls) {
      return { control: null, attribute: null, targetName: 'Taxon' };
    }

    const candidates: { name: string; ctrl: AbstractControl; attr: MetaAttribute; score: number }[] = [];

    for (const [name, ctrl] of Object.entries(occForm.controls)) {
      const attr = (ctrl as FormControlWithAttribute)?.attribute;
      if (attr?.relationshipTarget) {
        const target = attr.relationshipTarget;
        let score = 0;
        if (/^(taxon|species)$/i.test(target) || /^(taxon|species)$/i.test(attr.name)) {
          score += 100;
        } else if (!/^(location|job|site|user)$/i.test(target)) {
          score += 20;
        }
        if (Array.isArray(attr.typeaheadSearch) && attr.typeaheadSearch.length > 0) {
          score += 10;
        }
        candidates.push({ name, ctrl, attr, score });
      }
    }

    if (candidates.length > 0) {
      candidates.sort((a, b) => b.score - a.score);
      const best = candidates[0];
      return {
        control: best.ctrl,
        attribute: best.attr,
        targetName: best.attr.relationshipTarget || 'Taxon',
      };
    }

    for (const fallbackName of ['taxon_id', 'species_id', 'taxon', 'species']) {
      const ctrl = occForm.get(fallbackName);
      if (ctrl) {
        return {
          control: ctrl,
          attribute: ((ctrl as FormControlWithAttribute).attribute as MetaAttribute) ?? null,
          targetName: 'Taxon',
        };
      }
    }

    return { control: null, attribute: null, targetName: 'Taxon' };
  }

  private resolveOccurrenceOwnerMetaEntity(
    occForm: UntypedFormGroup | undefined,
    metaAttribute: MetaAttribute | null,
  ): MetaEntity | null {
    const formMeta = (occForm as any)?.metaEntity as MetaEntity | undefined;
    if (formMeta?.name) {
      return formMeta;
    }
    const occArray = this.resolveOccurrencesArray();
    const arrayTargetName = (occArray as any)?.attribute?.relationshipTarget as string | undefined;
    if (arrayTargetName && this.ctx?.metaEntityMap?.get(arrayTargetName)) {
      return this.ctx.metaEntityMap.get(arrayTargetName) ?? null;
    }
    const bindingName = this.mapTool?.occurrencesBinding?.trim() || 'occurrences';
    const parentAttr = this.ctx?.metaEntity?.attributes?.find((a) => a.name === bindingName);
    if (parentAttr?.relationshipTarget && this.ctx?.metaEntityMap?.get(parentAttr.relationshipTarget)) {
      return this.ctx.metaEntityMap.get(parentAttr.relationshipTarget) ?? null;
    }
    if (metaAttribute && this.ctx?.metaEntityMap) {
      for (const entity of this.ctx.metaEntityMap.values()) {
        if (
          entity.attributes?.some(
            (a) =>
              a === metaAttribute ||
              (a.name === metaAttribute.name &&
                a.relationshipTarget === metaAttribute.relationshipTarget),
          )
        ) {
          return entity;
        }
      }
    }
    return null;
  }

  private buildClusterSpeciesGroups(items: ClusterPopoverItem[]): ClusterSpeciesGroup[] {
    const mapByTaxon = new Map<string, ClusterSpeciesGroup>();
    for (const item of items) {
      const groupKey = `${item.taxonId ?? ''}::${item.taxonName}`;
      let group = mapByTaxon.get(groupKey);
      if (!group) {
        group = {
          taxonId: item.taxonId,
          taxonName: item.taxonName,
          count: 0,
          indices: [],
        };
        mapByTaxon.set(groupKey, group);
      }
      group.count++;
      group.indices.push(item.index);
    }
    return Array.from(mapByTaxon.values()).sort(
      (a, b) => b.count - a.count || a.taxonName.localeCompare(b.taxonName),
    );
  }

  private batchResolveTaxonNames(
    clusterKey: string,
    targetName: string,
    ownerMetaEntity: MetaEntity,
    manyToOneAttr: MetaAttribute,
    missingIds: string[],
  ): void {
    if (!this.typeaheadService || missingIds.length === 0) {
      return;
    }
    const uniqueIds = Array.from(new Set(missingIds));
    const chunkSize = 20; // NestJS TypeaheadService limits queries to 20 rows
    const chunks: string[][] = [];
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      chunks.push(uniqueIds.slice(i, i + chunkSize));
    }

    this.clusterLookupSub = forkJoin(
      chunks.map((chunk) =>
        this.typeaheadService!
          .searchByIdList(chunk, ownerMetaEntity, manyToOneAttr)
          .pipe(catchError(() => of([]))),
      ),
    )
      .pipe(takeUntil(this.destroy$))
      .subscribe((responses) => {
        for (const list of responses) {
          for (const item of list || []) {
            if (item?.id) {
              const label =
                item.displayText ||
                (item as any).name ||
                (item as any).canonical_name ||
                String(item.id);
              this.typeaheadLabelCache.set(`${targetName}:${item.id}`, label);
            }
          }
        }

        if (!this.clusterPopover || this.clusterPopover.clusterKey !== clusterKey) {
          return;
        }

        const updatedItems = this.clusterPopover.items.map((row) => {
          if (!row.taxonId) {
            return row;
          }
          const resolved = this.typeaheadLabelCache.get(`${targetName}:${row.taxonId}`);
          if (resolved) {
            return {
              ...row,
              taxonName: resolved,
              label: resolved,
            };
          }
          return row.taxonName === 'Loading...'
            ? { ...row, taxonName: `ID: ${row.taxonId.slice(0, 8)}`, label: `ID: ${row.taxonId.slice(0, 8)}` }
            : row;
        });

        this.clusterPopover = {
          ...this.clusterPopover,
          items: updatedItems,
          speciesGroups: this.buildClusterSpeciesGroups(updatedItems),
          isLoadingTaxa: false,
        };
        this.cdr.markForCheck();
      });
  }

  private hitTestReferenceLayers(event: any): void {
    if (!this.mapView || !this.referenceFeatureLayers?.length) {
      return;
    }
    const selectableLayers = this.referenceFeatureLayers
      .filter((r) => r.config.selectable !== false)
      .map((r) => r.layer);

    if (selectableLayers.length === 0) {
      return;
    }

    this.mapView
      .hitTest(event, { include: selectableLayers })
      .then((response: any) => {
        this.ngZone.run(() => {
          if (response.results?.length > 0) {
            const hit = response.results.find((r: any) => r.type === 'graphic' && r.graphic);
            if (hit && hit.graphic) {
              this.handleReferenceFeatureSelected(hit.graphic);
            }
          }
        });
      })
      .catch((err: any) => {
        console.warn('hitTest error:', err);
      });
  }

  private handleReferenceFeatureSelected(graphic: Graphic): void {
    if (!this.mapTool?.placeBinding) {
      return;
    }

    const placeCtrlName = this.mapTool.placeBinding.trim();
    const locationForm = this.getLocationForm();
    let placeControl = locationForm?.controls[placeCtrlName];
    if (!placeControl && this.ctx?.formMap) {
      for (const form of this.ctx.formMap.values()) {
        if (form instanceof FormGroup && form.controls[placeCtrlName]) {
          placeControl = form.controls[placeCtrlName];
          break;
        }
      }
    }

    const attrs = graphic.attributes || {};
    const placeName =
      attrs.name ||
      attrs.NAME ||
      attrs.Name ||
      attrs.FACILITY_NAME ||
      attrs.track_name ||
      attrs.TITLE ||
      (attrs.OBJECTID ? 'Place #' + attrs.OBJECTID : '');

    if (placeControl) {
      if (typeof placeControl.value === 'object' && placeControl.value !== null) {
        placeControl.patchValue({
          ...placeControl.value,
          id: attrs.gis_geometry_id || attrs.OBJECTID,
          name: placeName,
        });
      } else {
        placeControl.patchValue(placeName);
      }
      placeControl.markAsDirty();
      placeControl.updateValueAndValidity();
      this.cdr.markForCheck();
    }
  }

  renderMultipleGeometries(items: any[], zoomToExtent = true): void {
    if (!this.eventGraphicsLayer || !items || items.length === 0) {
      this.leaderGraphicsLayer?.removeAll();
      this.eventGraphicsLayer?.removeAll();
      this.occurrenceGraphicsLayer?.removeAll();
      this.leaderGraphics = [];
      this.hasMarker = false;
      return;
    }

    this.leaderGraphicsLayer?.removeAll();
    this.eventGraphicsLayer.removeAll();
    this.occurrenceGraphicsLayer?.removeAll();
    this.leaderGraphics = [];
    this.hasMarker = false;

    const geomAttr = this.mapTool?.geometry || 'geometry';
    const cpAttr = this.mapTool?.centerpoint || 'centerpoint';

    for (const item of items) {
      let geo = MapToolComponent.resolveProperty(item, geomAttr);
      if (!geo) {
        geo = item.location?.geometry ?? item.geometry ?? item.location_geometry;
      }
      geo = parseGeoJsonGeometry(geo);

      // Fallback to centerpoint (or legacy easting/northing) if geometry is absent
      if (!geo || !geo.coordinates) {
        let cp = MapToolComponent.resolveProperty(item, cpAttr);
        if (!cp) {
          cp = item.location?.centerpoint ?? item.location_centerpoint ?? item.centerpoint;
        }
        geo = parseGeoJsonGeometry(cp);
      }

      if (!geo || !geo.coordinates) {
        const easting =
          MapToolComponent.resolveProperty(item, this.mapTool?.easting) ??
          item.location?.easting ??
          item.easting;
        const northing =
          MapToolComponent.resolveProperty(item, this.mapTool?.northing) ??
          item.location?.northing ??
          item.northing;

        if (easting && northing) {
          const eNum = MapToolComponent.toNumber(easting);
          const nNum = MapToolComponent.toNumber(northing);
          if (eNum > 0 && nNum > 0) {
            const latLng = this.mapService.toLatLng({ easting: eNum, northing: nNum });
            geo = {
              type: 'Point',
              coordinates: [latLng.lng, latLng.lat],
            };
          }
        }
      }

      if (!geo || !geo.type || !geo.coordinates) {
        continue;
      }

      try {
        const popupTemplate = this.createPopupTemplate(item);
        const esriGeom = this.geoJsonToEsriGeometry(geo);
        if (!esriGeom) {
          continue;
        }

        if (esriGeom.type === 'point' || esriGeom.type === 'multipoint') {
          const symbol = new SimpleMarkerSymbol({
            style: 'circle',
            color: '#0d6efd',
            size: 10,
            outline: { color: '#ffffff', width: 1.5 },
          });
          this.eventGraphicsLayer.add(
            new Graphic({ geometry: esriGeom, symbol, attributes: item, popupTemplate }),
          );
          this.hasMarker = true;
        } else if (esriGeom.type === 'polyline') {
          const symbol = new SimpleLineSymbol({ color: '#6f42c1', width: 3 });
          this.eventGraphicsLayer.add(
            new Graphic({ geometry: esriGeom, symbol, attributes: item, popupTemplate }),
          );
          this.hasMarker = true;
        } else if (esriGeom.type === 'polygon') {
          const symbol = new SimpleFillSymbol({
            color: [253, 126, 20, 0.25],
            outline: { color: '#fd7e14', width: 2 },
          });
          this.eventGraphicsLayer.add(
            new Graphic({ geometry: esriGeom, symbol, attributes: item, popupTemplate }),
          );
          this.hasMarker = true;
        }
      } catch (e) {
        console.warn('Error rendering item geometry in map:', e);
      }
    }

    if (zoomToExtent && this.eventGraphicsLayer.graphics.length > 0 && this.mapView) {
      this.zoomToGraphics(this.eventGraphicsLayer.graphics.toArray());
    }
  }

  getMetaEntityName(): string {
    return (
      this.mapTool?.metaEntityName ||
      this.ctx?.metaEntity?.name ||
      this.ctx?.metaName ||
      (this.ctx?.metaPage?.templates &&
        this.ctx.metaPage.templates.find((t) => t.metaEntityName)?.metaEntityName) ||
      'CaptureEvent'
    );
  }

  formatDate(dateValue: any): string {
    if (!dateValue) return '';
    try {
      const pattern = this.stackConfig?.dateFormat || 'dd-MMM-yyyy';
      const formatter = DateTimeFormatter.ofPattern(pattern).withLocale(Locale.US);
      const zoneId = ZoneId.of('Pacific/Auckland');

      let zdt: ZonedDateTime;
      if (typeof dateValue === 'string') {
        if (
          dateValue.includes('+') ||
          dateValue.endsWith('Z') ||
          (dateValue.includes('-') && dateValue.lastIndexOf('-') > 10)
        ) {
          zdt = ZonedDateTime.parse(dateValue).withZoneSameInstant(zoneId);
        } else {
          const normalized = dateValue.replace(' ', 'T') + 'Z';
          zdt = ZonedDateTime.parse(normalized).withZoneSameInstant(zoneId);
        }
      } else if (dateValue instanceof Date) {
        zdt = ZonedDateTime.parse(dateValue.toISOString()).withZoneSameInstant(zoneId);
      } else {
        return String(dateValue);
      }
      return formatter.format(zdt);
    } catch (e) {
      console.warn('Error formatting date in MapToolComponent:', e);
      return String(dateValue);
    }
  }

  resolveDetailsUrl(item: any): string | null {
    if (!item || this.mapTool?.navigation === 'Disabled') {
      return null;
    }

    const entityId = item.id || item.entity_id;
    if (!entityId) {
      return null;
    }

    if (this.mapTool?.route) {
      let url = this.mapTool.route;
      url = url.replace('${id}', String(entityId));
      url = url.replace('${entity_id}', String(entityId));
      for (const key of Object.keys(item)) {
        if (url.includes(`\${${key}}`)) {
          url = url.replace(new RegExp(`\\$\\{${key}\\}`, 'g'), String(item[key] ?? ''));
        }
      }
      return url;
    }

    let targetEntity = this.mapTool?.targetMetaEntityName;
    if (!targetEntity) {
      if (item.meta_entity_name || item.metaEntityName) {
        targetEntity = item.meta_entity_name || item.metaEntityName;
      } else if (
        this.mapTool?.metaEntityName &&
        this.mapTool.metaEntityName.endsWith('SearchResult')
      ) {
        targetEntity = this.mapTool.metaEntityName.substring(
          0,
          this.mapTool.metaEntityName.length - 'SearchResult'.length,
        );
      } else {
        targetEntity = this.getMetaEntityName();
      }
    }

    return `/data/${targetEntity}/view/${entityId}`;
  }

  private createPopupTemplate(item: any): any {
    const title =
      item.field_number ||
      item.name ||
      item.title ||
      (item.id ? 'Item ' + String(item.id).substring(0, 8) : 'Result');
    const detailsUrl = this.resolveDetailsUrl(item);
    const entityId = item.id || item.entity_id;

    return {
      title: String(title),
      content: () => {
        const div = document.createElement('div');
        div.className = 'p-1';
        if (item.event_type) {
          const typeDiv = document.createElement('div');
          typeDiv.innerHTML = `<strong>Event Type:</strong> ${item.event_type}`;
          div.appendChild(typeDiv);
        }
        const place = item.place_name || item.location?.place_name || item.location_place_name;
        if (place) {
          const placeDiv = document.createElement('div');
          placeDiv.innerHTML = `<strong>Place:</strong> ${place}`;
          div.appendChild(placeDiv);
        }
        if (item.event_begin_date) {
          const dateDiv = document.createElement('div');
          dateDiv.innerHTML = `<strong>Date:</strong> ${this.formatDate(item.event_begin_date)}`;
          div.appendChild(dateDiv);
        }
        if (detailsUrl) {
          const btnDiv = document.createElement('div');
          btnDiv.className = 'mt-2';
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.className = 'btn btn-sm btn-primary text-white';
          btn.setAttribute('data-url', detailsUrl);
          if (entityId) {
            btn.setAttribute('data-entity-id', String(entityId));
          }
          btn.innerText = 'View Details';
          btn.onclick = (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            this.ngZone.run(() => {
              this.router.navigateByUrl(detailsUrl);
            });
          };
          btnDiv.appendChild(btn);
          div.appendChild(btnDiv);
        }
        return div;
      },
      actions: detailsUrl
        ? [
            {
              id: 'view-details',
              title: 'View Details',
              className: 'esri-icon-launch-link-external',
            },
          ]
        : [],
    };
  }

  private initReferenceLayers(): void {
    if (!this.map || !this.mapTool?.referenceLayers?.length) {
      return;
    }

    this.referenceFeatureLayers = [];

    for (const layerConfig of this.mapTool.referenceLayers) {
      if (!layerConfig.url) continue;

      const persistedVisible = this.mapPreferences?.getReferenceLayerVisibility(layerConfig.id);
      const initialVisible =
        layerConfig.id in this.referenceLayerVisibility
          ? this.referenceLayerVisibility[layerConfig.id]
          : typeof persistedVisible === 'boolean'
            ? persistedVisible
            : layerConfig.visible !== false;

      const featureLayer = new FeatureLayer({
        id: layerConfig.id,
        title: layerConfig.title || layerConfig.id,
        url: layerConfig.url,
        minScale: layerConfig.minScale ?? 0,
        maxScale: layerConfig.maxScale ?? 0,
        visible: initialVisible,
        outFields: ['*'],
        ...(layerConfig.opacity !== undefined ? { opacity: layerConfig.opacity } : {}),
        ...(layerConfig.renderer ? { renderer: layerConfig.renderer } : {}),
      });

      const anchorLayer = this.leaderGraphicsLayer || this.eventGraphicsLayer;
      if (anchorLayer) {
        const idx = this.map.layers.indexOf(anchorLayer);
        if (idx >= 0) {
          this.map.layers.add(featureLayer, idx);
        } else {
          this.map.add(featureLayer);
        }
      } else {
        this.map.add(featureLayer);
      }

      this.referenceFeatureLayers.push({ layer: featureLayer, config: layerConfig });
    }

    this.initLayerToggleWidget();
  }

  private initLayerToggleWidget(): void {
    if (!this.mapView || !this.referenceFeatureLayers.length) {
      return;
    }

    const container = document.createElement('div');
    container.className = 'esri-widget p-3 bg-white shadow-sm esri-layer-toggle-container';
    container.setAttribute('data-testid', 'layer-toggle-container');
    container.style.minWidth = '220px';
    container.style.maxWidth = '300px';
    container.style.display = 'flex';
    container.style.flexDirection = 'column';
    container.style.maxHeight = 'min(340px, 65vh)';

    const title = document.createElement('div');
    title.className = 'fw-bold mb-2 small text-uppercase text-secondary border-bottom pb-1';
    title.style.flexShrink = '0';
    title.innerText = 'Reference Layers';
    container.appendChild(title);

    const listContainer = document.createElement('div');
    listContainer.className = 'esri-layer-toggle-list';
    listContainer.setAttribute('data-testid', 'layer-toggle-list');
    listContainer.style.overflowY = 'auto';
    listContainer.style.minHeight = '0';
    listContainer.style.flex = '1 1 auto';
    listContainer.style.overscrollBehavior = 'contain';
    listContainer.style.paddingRight = '6px';
    (listContainer.style as any).scrollbarWidth = 'thin';
    (listContainer.style as any).scrollbarColor = '#94a3b8 #f1f5f9';
    container.appendChild(listContainer);

    this.referenceFeatureLayers.forEach(({ layer, config }, idx) => {
      const itemDiv = document.createElement('div');
      itemDiv.className = 'form-check form-switch';
      itemDiv.style.marginBottom = idx === this.referenceFeatureLayers.length - 1 ? '0' : '0.375rem';
      itemDiv.style.minHeight = '1.35rem';

      const input = document.createElement('input');
      input.className = 'form-check-input';
      input.type = 'checkbox';
      input.id = 'layer-toggle-' + config.id;
      input.setAttribute('data-testid', 'layer-toggle-checkbox-' + config.id);
      input.checked = layer.visible;

      input.addEventListener('change', () => {
        this.ngZone.run(() => {
          layer.visible = input.checked;
          this.referenceLayerVisibility[config.id] = input.checked;
          this.mapPreferences?.setReferenceLayerVisible(config.id, input.checked);
        });
      });

      const label = document.createElement('label');
      label.className = 'form-check-label small user-select-none';
      label.htmlFor = 'layer-toggle-' + config.id;
      label.innerText = config.title || config.id;
      label.setAttribute('data-testid', 'layer-toggle-label-' + config.id);

      itemDiv.appendChild(input);
      itemDiv.appendChild(label);
      listContainer.appendChild(itemDiv);
    });

    this.expandWidget = new Expand({
      view: this.mapView,
      content: container,
      expandIcon: 'layers',
      expandTooltip: 'Reference Layers',
    });

    this.expandTopLayerHandle?.remove();
    this.expandTopLayerHandle = reactiveUtils.watch(
      () => this.expandWidget?.topLayerDisabled,
      (disabled) => {
        if (disabled && this.expandWidget) {
          this.expandWidget.topLayerDisabled = false;
        }
      },
      { initial: true },
    );

    this.expandExpandedHandle?.remove();
    this.expandExpandedHandle = reactiveUtils.watch(
      () => this.expandWidget?.expanded,
      (expanded) => {
        this.ngZone.run(() => {
          this.isLayerMenuOpen = !!expanded;
          this.cdr.markForCheck();
        });
      },
      { initial: true },
    );

    if (this.expandWidget.container && typeof this.expandWidget.container === 'object') {
      (this.expandWidget.container as HTMLElement).setAttribute(
        'data-testid',
        'layer-toggle-expand',
      );
    }

    this.mapView.ui.add(this.expandWidget, 'top-left');
  }
}

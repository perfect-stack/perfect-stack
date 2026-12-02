import {ChangeDetectorRef, Component, effect, Injector, OnDestroy, OnInit, viewChild} from '@angular/core';
import {UploadPanelComponent} from "./upload-panel/upload-panel.component";
import {FormArray, FormControl, FormGroup, ReactiveFormsModule} from "@angular/forms";
import {
  DataImportClientMapping,
  DataImportModel,
  DataImportPopulatedColumn,
  DataImportSkippedColumn
} from "./upload-panel/data-import.model";
import {NgbTooltip} from "@ng-bootstrap/ng-bootstrap";
import {DataImportService} from "./data-import.service";
import {ActivatedRoute, RouterLink} from "@angular/router";
import {JobProgressMonitorComponent} from "../../job/job-progress-monitor/job-progress-monitor.component";
import {Job} from "../../job/job.model";
import {Location, NgClass} from '@angular/common';
import {JobService} from "../../job/job.service";
import {BackLinkComponent} from "../data-edit/back-link/back-link.component";

@Component({
  selector: 'lib-data-import',
  imports: [
    UploadPanelComponent,
    ReactiveFormsModule,
    NgbTooltip,
    RouterLink,
    JobProgressMonitorComponent,
    NgClass,
    BackLinkComponent
  ],
  templateUrl: './data-import.component.html',
  styleUrl: './data-import.component.css'
})
export class DataImportComponent implements OnInit, OnDestroy {

  uploadPanel = viewChild(UploadPanelComponent);

  clientMappings: DataImportClientMapping[] = [];
  job: Job | null = null;
  data: DataImportModel | null = null;
  form: FormArray;

  phase: null | 'validating' | 'importing' = null;

  jobIdValidate: string | null = null;
  jobIdImport: string | null = null;

  importStarted = false;

  private activeTooltip: NgbTooltip | null = null;
  private tooltipCloseTimeout: any = null;

  constructor(
    protected readonly dataImportService: DataImportService,
    protected readonly jobService: JobService,
    private route: ActivatedRoute,
    private location: Location,
    private injector: Injector,
    protected readonly cdr: ChangeDetectorRef) {
    effect(() => {
      const  uploadPanel = this.uploadPanel();
      if(uploadPanel) {
        const  uploadedData = uploadPanel.uploadedData();
        console.log('Data Import: uploadedData:', uploadedData);
        if(uploadedData) {
          this.data = null;
          this.form = null as any;
          this.importStarted = false;
          this.job = uploadedData as Job;
          this.jobIdValidate = this.job.id;
          this.phase = 'validating';

          console.log('Data Import: user uploaded file for job:', this.job);

          // We want to add the jobId and phase to the URL so that if the user refreshes the page,
          // the job progress monitor can pick up the job and continue monitoring it.
          this.location.replaceState(`/data/import?jobId=${this.job.id}&phase=validating`);
          this.onJobUpdated(this.job);
          this.cdr.markForCheck();
        }
      }
    }, {injector: this.injector});
  }

  ngOnInit(): void {
    this.dataImportService.getDataImportClientMapping().subscribe(mappings => {
      this.clientMappings = mappings;
      this.cdr.markForCheck();
    });

    // Initialise the component with the current status of the job taken from the parameters in the URL. This allows
    // the user to hit refresh on a job after their component has been asleep.
    this.route.queryParams.subscribe(params => {
      const jobId = params['jobId'];
      this.phase = params['phase'];

      switch (this.phase) {
        case 'validating':
          this.jobIdValidate = jobId;
          break;
        case 'importing':
          this.jobIdImport = jobId;
          break;
        default:
          this.jobIdValidate = null;
          this.jobIdImport = null;
      }

      if(jobId) {
        this.jobService.getJob(jobId).subscribe(job => {
          this.onJobUpdated(job);
        });
      } else {
        this.job = null;
        this.data = null;
        this.form = null as any;
        this.importStarted = false;
        this.jobIdValidate = null;
        this.jobIdImport = null;
      }
      this.cdr.markForCheck();
    });
  }

  ngOnDestroy(): void {
    this.cancelCloseTooltip();
    if (this.activeTooltip && this.activeTooltip.isOpen()) {
      this.activeTooltip.close();
    }
  }

  openTooltip(tooltip: NgbTooltip) {
    this.cancelCloseTooltip();
    if (this.activeTooltip && this.activeTooltip !== tooltip && this.activeTooltip.isOpen()) {
      this.activeTooltip.close();
    }
    this.activeTooltip = tooltip;
    if (!tooltip.isOpen()) {
      tooltip.open();
    }
  }

  cancelCloseTooltip() {
    if (this.tooltipCloseTimeout) {
      clearTimeout(this.tooltipCloseTimeout);
      this.tooltipCloseTimeout = null;
    }
  }

  scheduleCloseTooltip(tooltip: NgbTooltip, delayMs = 300) {
    this.cancelCloseTooltip();
    this.tooltipCloseTimeout = setTimeout(() => {
      if (tooltip.isOpen()) {
        tooltip.close();
      }
      if (this.activeTooltip === tooltip) {
        this.activeTooltip = null;
      }
      this.tooltipCloseTimeout = null;
    }, delayMs);
  }

  private createForm(data: DataImportModel) {
    this.form = new FormArray<FormGroup>([]);
    const dataRows = data.dataRows;
    for (let rowIdx = 0; rowIdx < dataRows.length; rowIdx++) {
      const rowGroup = new FormGroup({});
      this.form.push(rowGroup);

      const rowData = dataRows[rowIdx] || [];
      for(let colIdx = 0; colIdx < rowData.length; colIdx++) {
        const initialValue = rowData[colIdx] || '';
        rowGroup.addControl(`col-${colIdx}`, new FormControl(initialValue));
      }
    }
  }

  private syncFormValues(data: DataImportModel) {
    if (!this.form || !data?.dataRows) {
      return;
    }
    const rowGroups = this.form.controls as FormGroup[];
    for (let rowIdx = 0; rowIdx < data.dataRows.length; rowIdx++) {
      const rowGroup = rowGroups[rowIdx];
      const rowData = data.dataRows[rowIdx] || [];
      if (!rowGroup) continue;
      for (let colIdx = 0; colIdx < rowData.length; colIdx++) {
        const value = rowData[colIdx] || '';
        const controlName = `col-${colIdx}`;
        const control = rowGroup.get(controlName) as FormControl | null;
        if (control) {
          if (control.value !== value) {
            control.setValue(value, { emitEvent: false });
          }
        } else {
          rowGroup.addControl(controlName, new FormControl(value));
        }
      }
    }
  }

  get metaEntityName(): string | null {
    if (this.data?.dataFormat && this.clientMappings) {
      const mapping = this.clientMappings.find(m => m.title === this.data?.dataFormat);
      return mapping?.metaEntityName ?? null;
    }
    return null;
  }

  get headers(): string[] | null {
    if(this.data && this.data.headers) {
      return this.data.headers;
    }
    return null;
  }

  get uploadedFilename(): string {
    return this.data?.filename || this.job?.filename || '';
  }

  get formRows(): FormGroup[] {
    return this.form && this.form.controls ? this.form.controls as FormGroup[] : [];
  }

  formControls(formGroup: FormGroup): FormControl[] {
    return Object.values(formGroup.controls) as FormControl[];
  }

  isRowSkipped(rowIdx: number) {
    return !!this.data?.importResult?.[rowIdx]?.skipFlag;
  }

  isRowSkippedToolTip(rowIdx: number): string {
    if(this.isRowSkipped(rowIdx)) {
      const rowResult = this.data?.importResult?.[rowIdx];
      const skipReason = rowResult?.skipReason;
      switch (skipReason) {
        case 'Blank':
          return 'Row skipped due to blank fields';
        case 'Duplicate':
          return rowResult?.duplicateReason || 'Row skipped due to duplicate earlier in file';
        default:
          throw new Error(`Unhandled skip reason - ${skipReason}`);
      }
    }
    return '';
  }

  getRowProposedEntityJson(rowIdx: number): string | null {
    const proposed = this.data?.importResult?.[rowIdx]?.proposedEntity;
    return proposed ? JSON.stringify(proposed, null, 2) : null;
  }

  getRowActualEntityJson(rowIdx: number): string | null {
    const actual = this.data?.importResult?.[rowIdx]?.actualEntity;
    return actual ? JSON.stringify(actual, null, 2) : null;
  }

  get totalRowCount(): number {
    return this.data?.dataRows?.length ?? 0;
  }

  get skipRowCount(): number {
    if (!this.data?.importResult) return 0;
    return this.data.importResult.filter(r => r && (r.skipFlag || r.skipReason === 'Blank' || r.skipReason === 'Duplicate')).length;
  }

  get errorRowCount(): number {
    if (!this.data?.importResult) return 0;
    return this.data.importResult.filter(r => r && !r.skipFlag && r.errors && r.errors.length > 0).length;
  }

  get warningRowCount(): number {
    if (!this.data?.importResult) return 0;
    return this.data.importResult.filter(r => r && !r.skipFlag && r.warnings && r.warnings.length > 0).length;
  }

  get validRowCount(): number {
    if (!this.data?.importResult) return 0;
    return this.data.importResult.filter(r => r && !r.skipFlag && (!r.errors || r.errors.length === 0)).length;
  }

  get importedRowCount(): number {
    if (!this.data?.importResult) return 0;
    return this.data.importResult.filter(r => r && !!r.actualEntity).length;
  }

  get unprocessedRowCount(): number {
    const total = this.totalRowCount;
    const processed = this.data?.importResult?.length ?? 0;
    return Math.max(0, total - processed);
  }

  getRowResultSummary(rowIdx: number): 'Imported' | 'Duplicate' | 'Error' | 'Warning' | 'Skipped' | 'Valid' | 'Unprocessed' | '' {
    if (!this.data) {
      return '';
    }

    const rowResult = this.data?.importResult?.[rowIdx];
    if (!rowResult) {
      return 'Unprocessed';
    }

    if (rowResult.actualEntity) {
      return 'Imported';
    }

    if (rowResult.skipReason === 'Duplicate' || rowResult.duplicateReason) {
      return 'Duplicate';
    }

    if (rowResult.skipFlag || rowResult.skipReason === 'Blank') {
      return 'Skipped';
    }

    if (rowResult.errors && rowResult.errors.length > 0) {
      return 'Error';
    }

    if (rowResult.warnings && rowResult.warnings.length > 0) {
      return 'Warning';
    }

    return 'Valid';
  }

  getRowResultBadgeClass(rowIdx: number): string {
    const summary = this.getRowResultSummary(rowIdx);
    switch (summary) {
      case 'Imported':
        return 'bg-success text-white';
      case 'Valid':
        return 'bg-primary text-white';
      case 'Error':
        return 'bg-danger text-white';
      case 'Warning':
      case 'Duplicate':
        return 'bg-warning text-dark';
      case 'Skipped':
        return 'bg-secondary text-white';
      case 'Unprocessed':
        return 'bg-light text-muted border';
      default:
        return 'bg-light text-dark';
    }
  }

  hasRowTooltip(rowIdx: number): boolean {
    return !!this.getRowResultSummary(rowIdx);
  }

  findSkippedColumn(rowIdx: number, colIdx: number): DataImportSkippedColumn | null {
    const rowResult = this.data?.importResult?.[rowIdx];
    if (rowResult && rowResult.skippedColumns) {
      return rowResult.skippedColumns.find(sc => sc.col === colIdx) || null;
    }
    return null;
  }

  isCellSkipped(rowIdx: number, colIdx: number): boolean {
    if (this.isRowSkipped(rowIdx)) {
      return true;
    }
    return !!this.findSkippedColumn(rowIdx, colIdx);
  }

  isCellSkippedToolTip(rowIdx: number, colIdx: number): string {
    if (this.isRowSkipped(rowIdx)) {
      return this.isRowSkippedToolTip(rowIdx);
    }
    const skippedCol = this.findSkippedColumn(rowIdx, colIdx);
    if (skippedCol) {
      return skippedCol.reason || 'Column skipped (not part of data format)';
    }
    return '';
  }

  findPopulatedColumn(rowIdx: number, colIdx: number): DataImportPopulatedColumn | null {
    const rowResult = this.data?.importResult?.[rowIdx];
    if (rowResult && rowResult.populatedColumns) {
      return rowResult.populatedColumns.find(pc => pc.col === colIdx) || null;
    }
    return null;
  }

  isCellPopulated(rowIdx: number, colIdx: number): boolean {
    if (this.isCellSkipped(rowIdx, colIdx) || this.findErrors(rowIdx, colIdx) || this.findWarnings(rowIdx, colIdx)) {
      return false;
    }
    return !!this.findPopulatedColumn(rowIdx, colIdx);
  }

  isCellPopulatedToolTip(rowIdx: number, colIdx: number): string {
    if (this.isCellSkipped(rowIdx, colIdx) || this.findErrors(rowIdx, colIdx) || this.findWarnings(rowIdx, colIdx)) {
      return '';
    }
    const populatedCol = this.findPopulatedColumn(rowIdx, colIdx);
    if (populatedCol) {
      return populatedCol.reason || 'Auto-populated during import validation';
    }
    return '';
  }

  importHasErrors(): boolean {
    return this.errorRowCount > 0;
  }

  findErrors(rowIdx: number, colIdx: number) {
    const errors = [];
    const rowErrors = this.data?.importResult?.[rowIdx]?.errors;
    if (rowErrors) {
      for (const nextError of rowErrors) {
        if (nextError.cols && nextError.cols.includes(colIdx)) {
          errors.push(nextError);
        }
      }
    }

    return errors.length > 0 ? errors : null;
  }

  findErrorMessages(rowIdx: number, colIdx: number): string[] {
    const errors = this.findErrors(rowIdx, colIdx);
    if(errors && errors.length > 0) {
      return errors.map(nextError => nextError.message);
    }
    return [];
  }

  findErrorMessagesAsTooltip(rowIdx: number, colIdx: number): string {
    const errorMessages = this.findErrorMessages(rowIdx, colIdx);
    return errorMessages && errorMessages.length > 0 ? errorMessages.join(' ') : '';
  }

  findWarnings(rowIdx: number, colIdx: number) {
    const warnings = [];
    const rowWarnings = this.data?.importResult?.[rowIdx]?.warnings;
    if (rowWarnings) {
      for (const nextWarning of rowWarnings) {
        if (nextWarning.cols && nextWarning.cols.includes(colIdx)) {
          warnings.push(nextWarning);
        }
      }
    }

    return warnings.length > 0 ? warnings : null;
  }

  findWarningMessages(rowIdx: number, colIdx: number): string[] {
    const warnings = this.findWarnings(rowIdx, colIdx);
    if (warnings && warnings.length > 0) {
      return warnings.map(nextWarning => nextWarning.message);
    }
    return [];
  }

  findWarningMessagesAsTooltip(rowIdx: number, colIdx: number): string {
    const warningMessages = this.findWarningMessages(rowIdx, colIdx);
    return warningMessages && warningMessages.length > 0 ? warningMessages.join(' ') : '';
  }

  findRowLevelErrors(rowIdx: number) {
    const errors = [];
    const rowErrors = this.data?.importResult?.[rowIdx]?.errors;
    if (rowErrors) {
      for (const nextError of rowErrors) {
        if (!nextError.cols || nextError.cols.length === 0) {
          errors.push(nextError);
        }
      }
    }

    return errors.length > 0 ? errors : null;
  }

  hasRowLevelErrors(rowIdx: number): boolean {
    return !!this.findRowLevelErrors(rowIdx);
  }

  findAllRowErrorMessages(rowIdx: number): string[] {
    const rowErrors = this.data?.importResult?.[rowIdx]?.errors;
    if (rowErrors && rowErrors.length > 0) {
      return rowErrors.map(nextError => nextError.message);
    }
    return [];
  }

  findAllRowWarningMessages(rowIdx: number): string[] {
    const rowWarnings = this.data?.importResult?.[rowIdx]?.warnings;
    if (rowWarnings && rowWarnings.length > 0) {
      return rowWarnings.map(nextWarning => nextWarning.message);
    }
    return [];
  }

  findRowLevelErrorMessagesAsTooltip(rowIdx: number): string {
    const errors = this.findRowLevelErrors(rowIdx);
    if (errors && errors.length > 0) {
      return errors.map(nextError => nextError.message).join(' ');
    }
    return '';
  }

  onImportData() {
    if(this.data && !this.importHasErrors()) {
      this.importStarted = true;
      this.cdr.markForCheck();
      this.dataImportService.importData(this.data).subscribe(result => {
        console.log('Data Import: got result:', result);
        this.job = result;
        this.jobIdImport = result.id;
        this.phase = 'importing';
        this.location.replaceState(`/data/import?jobId=${result.id}&phase=importing`);
        this.data = JSON.parse(result.data) as DataImportModel;
        if (!this.form) {
          this.createForm(this.data);
        } else {
          this.syncFormValues(this.data);
        }
        this.cdr.markForCheck();
      });
    }
  }

  onJobUpdated(job: Job | null) {
    if(job) {
      this.job = job;

      if (job.data) {
        const dataProgress = JSON.parse(job.data) as DataImportModel;
        if (!this.data || !this.form) {
          this.data = dataProgress;
          this.createForm(this.data);
        } else {
          this.data = dataProgress;
          this.syncFormValues(this.data);
        }
      }

      console.log(`Data Import: job updated - job:`, this.job);
      console.log(`Data Import: job updated - data:`, this.data);
      this.cdr.markForCheck();
    }
  }

  // Row filtering
  rowFilter: 'all' | 'errors' | 'warnings' | 'imported' | 'valid' | 'skipped' = 'all';

  setRowFilter(filter: 'all' | 'errors' | 'warnings' | 'imported' | 'valid' | 'skipped'): void {
    this.rowFilter = filter;
    this.cdr.markForCheck();
  }

  isRowVisible(rowIdx: number): boolean {
    if (this.rowFilter === 'all') return true;
    const summary = this.getRowResultSummary(rowIdx);
    const rowResult = this.data?.importResult?.[rowIdx];
    switch (this.rowFilter) {
      case 'errors':
        return summary === 'Error';
      case 'warnings':
        return !!(rowResult && !rowResult.skipFlag && rowResult.warnings && rowResult.warnings.length > 0);
      case 'imported':
        return summary === 'Imported';
      case 'valid':
        return summary === 'Valid' || summary === 'Warning';
      case 'skipped':
        return summary === 'Skipped' || summary === 'Duplicate';
      default:
        return true;
    }
  }

  get visibleRowCount(): number {
    switch (this.rowFilter) {
      case 'errors':
        return this.errorRowCount;
      case 'warnings':
        return this.warningRowCount;
      case 'imported':
        return this.importedRowCount;
      case 'valid':
        return this.validRowCount;
      case 'skipped':
        return this.skipRowCount;
      default:
        return this.totalRowCount;
    }
  }

  // Review & Acceptance
  acceptInProgress = false;
  acceptSuccess = '';
  acceptError = '';

  canAccept(): boolean {
    return !!(this.job &&
      this.job.status === 'Completed' &&
      this.phase === 'importing' &&
      this.importedRowCount > 0 &&
      this.data?.reviewStatus !== 'Accepted');
  }

  acceptImport(): void {
    if (!this.job) return;
    this.acceptInProgress = true;
    this.acceptError = '';
    this.acceptSuccess = '';
    this.dataImportService.acceptJob(this.job.id).subscribe({
      next: (res) => {
        this.acceptInProgress = false;
        this.acceptSuccess = res.message || 'Imported entities accepted successfully.';
        if (this.data) {
          this.data.reviewStatus = 'Accepted';
        }
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.acceptInProgress = false;
        this.acceptError = err?.error?.message || err?.message || 'Failed to accept import';
        this.cdr.markForCheck();
      }
    });
  }

  // Rollback / Entity Deletion
  showRollbackModal = false;
  rollbackInProgress = false;
  rollbackError = '';
  rollbackSuccess = '';

  canRollback(): boolean {
    return !!(this.job &&
      this.job.status === 'Completed' &&
      this.phase === 'importing' &&
      this.importedRowCount > 0);
  }

  openRollbackModal(): void {
    this.showRollbackModal = true;
    this.rollbackError = '';
  }

  closeRollbackModal(): void {
    this.showRollbackModal = false;
    this.rollbackError = '';
  }

  confirmRollback(): void {
    if (!this.job) return;
    this.rollbackInProgress = true;
    this.rollbackError = '';
    this.dataImportService.rollbackJob(this.job.id).subscribe({
      next: (res) => {
        this.rollbackInProgress = false;
        this.showRollbackModal = false;
        this.rollbackSuccess = `Rollback complete: deleted ${res.deletedCount} imported entities.`;
        if (this.job) {
          this.job.status = 'RolledBack';
        }
        if (this.data) {
          this.data.status = 'error';
          this.data.importedEntityList = [];
          if (this.data.importResult) {
            this.data.importResult.forEach(r => {
              if (r && r.actualEntity) {
                r.actualEntity = null;
              }
            });
          }
        }
        this.cdr.markForCheck();
      },
      error: (err) => {
        this.rollbackInProgress = false;
        this.rollbackError = err?.error?.message || err?.message || 'Failed to rollback import';
        this.cdr.markForCheck();
      }
    });
  }
}

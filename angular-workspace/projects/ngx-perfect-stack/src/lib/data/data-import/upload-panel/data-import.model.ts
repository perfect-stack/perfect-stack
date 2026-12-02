export class DataImportError {
  row!: number;
  cols!: number[];
  message!: string;
}

export type SkipReason = "Processed" | "Blank" | "Duplicate";

export class DataImportSkippedColumn {
  col!: number;
  reason!: string;
}

export class DataImportPopulatedColumn {
  col!: number;
  value!: string;
  reason?: string;
}

export class DataImportRowResult {
  skipReason!: SkipReason;
  duplicateReason?: string;
  skipFlag!: boolean;
  errors!: DataImportError[];
  warnings?: DataImportError[];
  importedEntity!: any;
  skippedColumns!: DataImportSkippedColumn[];
  populatedColumns?: DataImportPopulatedColumn[];
  proposedEntity?: any;
  actualEntity?: any;
}

export class DataImportModel {
  status!: "loaded" | "validated" | "imported" | "error";
  dataFormat!: string;
  filename?: string;
  executedBy?: string;
  headers!: string[];
  dataRows!: string[][];

  importedEntityList!: (string | null)[];

  // When checking for duplicates in the File being imported it was important to keep the data structures as
  // close to pure JSON as possible, so this duplicationCheckList could/should be a Set, but was kept as an
  // array of strings.
  duplicateCheckList!: string[];

  importResult!: DataImportRowResult[];
  preservedPopulatedColumns?: DataImportPopulatedColumn[][];
  parameters?: Record<string, any>;
  jobId?: string;
  reviewStatus?: 'Review' | 'Accepted';
}

export interface DataImportParameter {
  name: string;
  label: string;
  type: 'entity-select' | 'select' | 'text';
  entityName?: string;
  displayField?: string;
  secondaryDisplayField?: string;
  required?: boolean;
  defaultValue?: any;
  options?: { label: string; value: any }[];
}

export type DataImportClientMapping = {
  title: string;
  metaEntityName: string;
  category?: string;
  parameters?: DataImportParameter[];
  supportsTemplates?: boolean;
  supportsSchemaCheck?: boolean;
  supportsAccept?: boolean;
};

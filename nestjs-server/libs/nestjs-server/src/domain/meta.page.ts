export enum ComponentType {
  BadgeList = 'BadgeList',
  DatePicker = 'DatePicker',
  Media = 'Media',
  MediaGallery = 'MediaGallery',
  TextArea = 'TextArea',
  TextInput = 'TextInput',
  Select = 'Select',
  SelectTwo = 'SelectTwo',
  Spy = 'Spy',
  EnumerationEdit = 'EnumerationEdit',
  Url = 'Url',
}

export class Cell {
  width: string;
  height: string;
  attributeName?: string;
  component?: string; // The "type" of component used to display stuff in this cell, e.g. "Page reference"
  componentData?: ComponentData;
  noItemsHtml?: string; // Html displayed when no items
  footerHtml?: string; // Footer html that appears under the component (only in edit mode)
  tool?: Tool;
  template?: Template;
  displayOnly?: boolean;
  media_cols?: string;
  media_rows?: string;
  options?: string;
}

export class ComponentData {}

export class SelectTwoComponentData implements ComponentData {
  secondaryAttributeName: string;
}

export enum TemplateType {
  form = 'form',
  table = 'table',
  card = 'card',
  map = 'map',
  chart = 'chart',
  formList = 'formList',
}

export enum TemplateLocationType {
  TopRight = 'TopRight',
  BottomLeft = 'BottomLeft',
  BottomMiddle = 'BottomMiddle',
  BottomRight = 'BottomRight',
}

export enum ToolType {
  Button = 'Button',
  ButtonGroup = 'ButtonGroup',
  ButtonTabs = 'ButtonTabs',
  Icon = 'Icon',
  Image = 'Image',
  Link = 'Link',
  Map = 'Map',
  Select = 'Select',
  TextTool = 'TextTool',
  Tree = 'Tree',
}

export class Tool {
  type: ToolType;
  containerStyles: string;
  styles: string;
  label: string;
  modes: string; // comma separated list of modes for when this Tool will be made visible. If blank, then it's always visible.

  static isTool(something: any) {
    return (
      something.type && Object.values(ToolType).indexOf(something.type) >= 0
    );
  }
}

export class ButtonTool extends Tool {
  action: string;
  route: string;
}

export class ButtonGroupTool extends Tool {
  action: string;
  route: string;
}

export class ButtonTabsTool extends Tool {
  templateIndex: number; // the template number that this tool will operate on
  template1: string; // The template names to use as Tabs. The Tab name will come from the template heading
  template2: string;
  template3: string;
  template4: string;
  template5: string;
  template6: string;
  template7: string;
}

export class ImageTool extends Tool {
  imageUrl: string;
}

export class LinkTool extends Tool {
  action: string;
  route: string;
  text: string; // This does not support full html, just put <a>markers around the link text</a>
}

export interface MapReferenceLayer {
  id: string;
  title: string;
  url: string;
  minScale?: number;
  maxScale?: number;
  visible?: boolean;
  selectable?: boolean;
  placeType?: string;
  opacity?: number;
  renderer?: any;
}

export class MapTool extends Tool {
  geometry?: string;
  easting: string;
  northing: string;
  placeBinding?: string;
  referenceLayers?: MapReferenceLayer[];
}

export class TextTool extends Tool {
  text: string;
}

export class IconTool extends Tool {
  iconName: string;
}

export interface TreeNodeTypeConfig {
  metaEntityName: string;
  displayAttribute?: string;
  displayTemplate?: string;
  secondaryAttribute?: string;
  badgeAttribute?: string;
  badge?: string;
  badgeColor?: string;
  badgeClass?: string;
  icon?: string;
  route?: string;
  pageView?: string;
  childRelationships?: string[];
}

export interface TreeNodeDto {
  id: string;
  entityType: string;
  label: string;
  secondaryLabel?: string;
  badge?: string;
  icon?: string;
  route?: string;
  pageView?: string;
  children?: TreeNodeDto[];
  isLeaf?: boolean;
}

export class TreeTool extends Tool {
  metaEntityName: string;
  displayAttribute?: string;
  secondaryAttribute?: string;
  badgeAttribute?: string;
  initialDepth?: number;
  initialExpandDepth?: number;
  route?: string;
  treeType?: 'SelfReferencing' | 'EntityChain';
  nodeTypes?: Record<string, TreeNodeTypeConfig>;
  masterDetail?: boolean;
  splitRatio?: number;
  orderByName?: string;
  orderByDir?: 'ASC' | 'DESC';
  filterAttribute?: string;
}

export type TemplateLocationMap = {
  [key in TemplateLocationType]?: Tool;
};

export class Template {
  templateHeading: string;
  binding: string;
  metaEntityName: string;
  type: TemplateType;
  cells: Cell[][] = [
    [
      { width: '3', height: '1' },
      { width: '3', height: '1' },
      { width: '3', height: '1' },
      { width: '3', height: '1' },
    ],
    [
      { width: '6', height: '1' },
      { width: '6', height: '1' },
    ],
  ];
  locations: TemplateLocationMap;

  styles: string; // CSS style classes

  // for table templates
  customQuery?: string; // for when we need to call for complex custom queries
  orderByName: string; // Only for search result tables
  orderByDir: string; // Only for search result tables
  noItemsHtml: string; // Html displayed when no items
  navigation?: TemplateNavigationType;
  route?: string;
  displayOnly?: boolean;
  selectionMode?: 'multiple';
  channel?: string;
  filterLabelAttribute?: string;
  filterEmptyText?: string;
}

export enum TemplateNavigationType {
  Disabled = 'Disabled',
  Enabled = 'Enabled',
}

export type TemplateMap = {
  [key: string]: Template;
};

export enum PageType {
  search = 'search',
  search_edit = 'search_edit',
  view_edit = 'view_edit',
  map = 'map',
  content = 'content',
  composite = 'composite',
}

export enum LayoutStyle {
  NewYork = 'New York',
  Paris = 'Paris',
  Stockholm = 'Stockholm',
  Venice = 'Venice',
}

export enum ResultCardinalityType {
  QueryOne = 'QueryOne',
  QueryMany = 'QueryMany',
}

export enum QueryType {
  Entity = 'Entity',
  Custom = 'Custom',
}

export class DataQuery {
  dataName: string;
  resultCardinality: ResultCardinalityType;
  queryType: QueryType;
  queryName: string;
  fieldName: string;
  parameter: string;
  orderByName: string;
  orderByDir: string;
}

export class MetaPage {
  name: string;
  title: string;
  type: PageType;
  layoutStyle: LayoutStyle;
  dataQueryList: DataQuery[] = [];
  templates: Template[] = [];
}

import { ShowcaseItem } from '../showcase.model';
import { AttributeType, ComparisonOperator, VisibilityType } from '@perfect-stack/ngx-perfect-stack';

// -------------------------------------------------------------------------
// CATEGORY: Media & Geospatial
// -------------------------------------------------------------------------
export const mediaGalleryControlRegistration: ShowcaseItem = {
  id: 'media-gallery-control',
  name: 'MediaGalleryControlComponent',
  selector: '<lib-media-gallery-control>',
  category: 'Media & Geospatial',
  description: 'Multi-asset thumbnail grid gallery. Renders responsive columns of image previews with page navigation and click-to-enlarge capabilities.',
  attribute: {
    name: 'media_files',
    label: 'Media Files',
    description: 'Patient media attachments',
    type: AttributeType.ManyToMany,
    visibility: VisibilityType.Visible,
    comparisonField: '',
    comparisonOperator: ComparisonOperator.Equals,
    relationshipTarget: 'Media',
    relationshipThrough: 'PetMedia',
    typeaheadSearch: [],
    discriminator: { entityMappingList: [], discriminatorName: '', discriminatorType: '' },
    rules: [],
    enumeration: [],
    unitOfMeasure: '',
    scale: '',
  },
  cell: {
    width: '12',
    height: '2',
    attributeName: 'media_files',
    component: 'MediaGallery',
    media_cols: '4',
    media_rows: '1',
    hideLabel: true,
  },
  initialValue: [
    { id: '1', s3_arn: 'Image/20211125_185945.jpg', original_filename: '20211125_185945.jpg', comments: '<p>Photo 1</p>' },
    { id: '2', s3_arn: 'Image/20211125_190034.jpg', original_filename: '20211125_190034.jpg', comments: '<p>Photo 2</p>' },
    { id: '3', s3_arn: 'Image/20220613_182750.jpg', original_filename: '20220613_182750.jpg', comments: '<p>Photo 3</p>' },
    { id: '4', s3_arn: 'Image/20220905_183756.jpg', original_filename: '20220905_183756.jpg', comments: '<p>Photo 4</p>' }
  ],
  samplePresets: [
    {
      label: '4 Photos Grid',
      value: [
        { id: '1', s3_arn: 'Image/20211125_185945.jpg', original_filename: '20211125_185945.jpg', comments: '<p>Photo 1</p>' },
        { id: '2', s3_arn: 'Image/20211125_190034.jpg', original_filename: '20211125_190034.jpg', comments: '<p>Photo 2</p>' },
        { id: '3', s3_arn: 'Image/20220613_182750.jpg', original_filename: '20220613_182750.jpg', comments: '<p>Photo 3</p>' },
        { id: '4', s3_arn: 'Image/20220905_183756.jpg', original_filename: '20220905_183756.jpg', comments: '<p>Photo 4</p>' }
      ]
    },
    {
      label: '2 Photos Grid',
      value: [
        { id: '1', s3_arn: 'Image/20211125_185945.jpg', original_filename: '20211125_185945.jpg', comments: '<p>Photo 1</p>' },
        { id: '2', s3_arn: 'Image/20211125_190034.jpg', original_filename: '20211125_190034.jpg', comments: '<p>Photo 2</p>' }
      ]
    },
    {
      label: 'Empty Gallery',
      value: []
    }
  ],
  docProperties: [
    { property: 'Supported Type', description: 'ManyToMany (through link entity such as PetMedia) or OneToMany relationship target (e.g. Media).' },
    { property: 'Grid Dimensions', description: 'Configured via cell.media_cols and cell.media_rows (defaults to 4x1 with 4x1 / 4x2 / 4x3 row switcher).' },
    { property: 'Pagination & Lightbox', description: 'Page numbers and items per page computed dynamically; clicking a thumbnail opens a full-size preview lightbox.' },
    { property: 'Comments & Visibility', description: 'Supports TinyMCE Html comments, sanitized hover tooltips, and hideWhenEmpty collapsing.' }
  ],
  metaPageJson: {
    width: '12',
    height: '2',
    attributeName: 'media_files',
    component: 'MediaGallery',
    media_cols: '4',
    media_rows: '1',
    hideLabel: true
  },
  featurePath: '/assets/features/components/media-gallery-control.feature',
  fallbackFeature: `Feature: Media Gallery Control Component
  As a clinician reviewing multi-image diagnostics
  I want a thumbnail grid gallery of media attachments
  So that I can scan multiple images and navigate pages quickly

  @showcase @media-gallery-control
  Scenario: Display media gallery control in the Component Showcase
    When I navigate to "/showcase/media-gallery-control"
    Then the showcase header should display "MediaGalleryControlComponent"
    And the media gallery control should be visible
    When I click the showcase button "btn-mode-view"
    Then the media gallery control should be visible
    When I click the showcase button "btn-mode-edit"
    Then the media gallery control should be visible`
};
